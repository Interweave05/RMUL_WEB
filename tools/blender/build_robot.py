"""Infantry robot for the game, assembled from the fangzhen showcase geometry.

  blender -b --factory-startup --python tools/blender/build_robot.py -- [--preview out.png] [--fast]

Input : tools/source/{geometry.json,meshes.npz}  (exported by fangzhen `python -m showcase.cinema`;
        CAD meshes from rm-controls/rm_description, BSD-3-Clause)
Output: public/assets/robot.glb + robot_{chassis,gimbal,small}.png (then run tools/pack_textures.sh)

Coordinates stay z-up / x-forward / metres (glTF is written with export_yup=False).
Node origins are the joint frames used by shared/robotspec.ts.
"""
import json, math, sys, time
from pathlib import Path
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Quaternion, Vector

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT = ROOT / "tools/source", ROOT / "public/assets"
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
FAST = "--fast" in argv
OUT.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
geo = json.loads((SRC / "geometry.json").read_text())
npz = np.load(SRC / "meshes.npz")
bodies = geo["bodies"]

MATS = {}
def mat(name, color=(.5, .5, .5), metallic=0., rough=.5, emit=None):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 3
    MATS[name] = m
    return m

mat("aluminium", (.78, .79, .81), 1, .3)
mat("anodised", (.035, .037, .042), .8, .38)
mat("carbon", (.022, .023, .026), .2, .32)
mat("rubber", (.02, .02, .022), 0, .8)
mat("plastic", (.012, .012, .013), 0, .42)
mat("accent", (.05, .3, .9), 0, .4, (.1, .45, 1))
mat("led", (.7, .8, 1), 0, .3, (.3, .6, 1))
mat("armor", (.03, .035, .045), 0, .16)
mat("sticker", (.8, .8, .8), 0, .5)
mat("lens", (.01, .01, .015), .2, .05)
mat("hpbar", (.1, .3, .9), 0, .3, (.1, .45, 1))
mat("steel", (.55, .56, .58), 1, .25)

# decimation ratio per CAD mesh
RATIO = {"base": .80, "yaw": .9, "pitch": .7, "trigger": .5, "wheel": .60, "roller": .16,
         "camera": .35, "friction": .5}
cache = {}

def cad(name):
    if name in cache:
        return cache[name]
    v, f = npz[f"mesh_{name}_v"], npz[f"mesh_{name}_f"]
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], f.tolist())
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    r = RATIO.get(name, 1)
    if name != "roller":   # CAD faces are flat: dissolving coplanar triangles first is lossless
        md = ob.modifiers.new("p", "DECIMATE"); md.decimate_type = "DISSOLVE"
        md.angle_limit = math.radians(6 if name in ("wheel", "camera", "friction") else 2)
        ob.modifiers.new("t", "TRIANGULATE")
    if r < 1:
        md = ob.modifiers.new("d", "DECIMATE"); md.ratio = r; md.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    out = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    print(f"cad {name}: {len(f)} -> {len(out.polygons)}")
    cache[name] = out
    return out

def finish(ob, bevel=0., segs=2, angle=30):
    """apply bevel, then normals"""
    if bevel:
        md = ob.modifiers.new("b", "BEVEL"); md.width = bevel; md.segments = segs
        md.limit_method = "ANGLE"; md.angle_limit = math.radians(40)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        ob.modifiers.clear(); ob.data = me
    return ob

groups = {k: [] for k in ("chassis", "wheel", "yaw", "pitch", "armor")}

def add(group, me, material, matrix, bevel=0., segs=2, copy=True):
    ob = bpy.data.objects.new(group, me.copy() if copy else me)
    scene.collection.objects.link(ob)
    finish(ob, bevel, segs)
    ob.data.transform(matrix)
    if matrix.determinant() < 0:
        ob.data.flip_normals()
    ob.data.materials.clear(); ob.data.materials.append(MATS[material])
    groups[group].append(ob)
    return ob

def T(pos=(0, 0, 0), quat=None, euler=None):
    m = Matrix.Translation(Vector(pos))
    if quat is not None: m = m @ Quaternion(quat).to_matrix().to_4x4()
    if euler is not None:
        from mathutils import Euler
        m = m @ Euler(euler).to_matrix().to_4x4()
    return m

def cube(half):
    me = bpy.data.meshes.new("cube"); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2)
    for v in bm.verts: v.co = Vector((v.co.x*half[0], v.co.y*half[1], v.co.z*half[2]))
    bm.to_mesh(me); bm.free(); return me

def cyl(r, h, seg=40, r2=None):
    me = bpy.data.meshes.new("cyl"); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    bm.to_mesh(me); bm.free(); return me

def tube(ro, ri, h, seg=40):
    me = bpy.data.meshes.new("tube"); bm = bmesh.new(); rings = []
    for (r, z) in ((ro, -h/2), (ro, h/2), (ri, h/2), (ri, -h/2)):
        rings.append([bm.verts.new((r*math.cos(2*math.pi*k/seg), r*math.sin(2*math.pi*k/seg), z)) for k in range(seg)])
    for a in range(4):
        A, B = rings[a], rings[(a+1) % 4]
        for k in range(seg):
            bm.faces.new((A[k], A[(k+1) % seg], B[(k+1) % seg], B[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); return me

XAX = (0, math.pi/2, 0)     # cylinder z -> x
YAX = (math.pi/2, 0, 0)     # cylinder z -> y

# --------------------------------------------------------------- CAD + showcase primitives
byname = {b["name"]: b["id"] for b in bodies if b["name"]}
r0 = byname["r0"]
for g in geo["geoms"]:
    m = T(g["pos"], g["quat"])
    if g["body"] == r0:
        if g["mesh"] == "base": add("chassis", cad("base"), "aluminium", m)
        elif g["mesh"] == "trigger": add("chassis", cad("trigger"), "anodised", m)
    elif g["body"] == byname["r0_wheel_0"]:
        if g["mesh"] == "wheel": add("wheel", cad("wheel"), "aluminium", m)
        elif g["mesh"] == "roller": add("wheel", cad("roller"), "rubber", m)
    elif g["body"] == byname["r0_yaw"] and g["mesh"] == "yaw":
        add("yaw", cad("yaw"), "anodised", m)
    elif g["body"] == byname["r0_pitch"] and g["type"] == 7:
        n = g["mesh"]
        add("pitch", cad(n), {"pitch": "aluminium"}.get(n, "anodised"), m)

# chassis deck (carbon plate with cut corners), yaw bearing, referee main-control module
def plate(points, t):
    me = bpy.data.meshes.new("plate"); bm = bmesh.new()
    vs = [bm.verts.new((x, y, -t/2)) for x, y in points]
    f = bm.faces.new(vs); r = bmesh.ops.extrude_face_region(bm, geom=[f])
    for e in r["geom"]:
        if isinstance(e, bmesh.types.BMVert): e.co.z += t
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); return me
deck = [(-.195, -.115), (-.155, -.155), (.045, -.155), (.085, -.115), (.085, .115), (.045, .155), (-.155, .155), (-.195, .115)]
add("chassis", plate(deck, .004), "carbon", T((0, 0, .128)), .0008)
add("chassis", plate([(x*.98, y*.98) for x, y in deck], .003), "carbon", T((0, 0, .113)), .0006)
for x, y in ((-.17, -.10), (-.17, .10), (.06, -.10), (.06, .10), (-.06, -.14), (-.06, .14)):
    add("chassis", cyl(.004, .014, 16), "aluminium", T((x, y, .1205)))
    add("chassis", cyl(.0045, .003, 6), "steel", T((x, y, .1312)), .0004, 1)
add("chassis", cyl(.095, .07, 64), "anodised", T((0, 0, .035)), .002)
add("chassis", tube(.062, .046, .026, 64), "aluminium", T((0, 0, .143)), .0012)
add("chassis", cyl(.040, .14, 48), "anodised", T((0, 0, .09)))
# electronics on the deck: main controller, supercap bank, power module
add("chassis", cube((.028, .040, .011)), "plastic", T((-.150, .060, .142)), .002)
add("chassis", cube((.0125, .026, .0012)), "accent", T((-.150, .060, .1535)), .0005, 1)
add("chassis", cube((.030, .046, .015)), "plastic", T((-.150, -.052, .146)), .003)
for k in range(4):
    add("chassis", cyl(.0085, .040, 20), "steel", T((-.166 + .0105*k, -.052, .158), euler=YAX), .001)
# cable loops
def cable(group, pts, r=.0028, material="plastic"):
    cu = bpy.data.curves.new("c", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = 2
    cu.resolution_u = 8
    s = cu.splines.new("NURBS"); s.points.add(len(pts)-1); s.use_endpoint_u = True; s.order_u = 3
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    ob = bpy.data.objects.new("c", cu); scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); bpy.data.objects.remove(ob)
    add(group, me, material, Matrix.Identity(4))
for y in (-.03, .03):
    cable("chassis", [(-.12, y*1.6, .142), (-.095, y*1.4, .165), (-.072, y, .150), (-.05, y*.7, .148)])
cable("chassis", [(-.15, .02, .142), (-.17, .0, .17), (-.155, -.02, .160)], .0022)

# yaw: turntable ring
add("yaw", cyl(.074, .012, 72), "anodised", T((0, 0, .001)), .0015)
add("yaw", tube(.0765, .0735, .004, 72), "accent", T((0, 0, .0015)))
add("yaw", cube((.026, .040, .004)), "anodised", T((-.036, 0, .010)), .001)

# pitch: hopper box, barrel, speed-monitor module, VTM camera, HP light-bar module
hop = [(-.098, -.052), (-.088, -.061), (.092, -.061), (.105, -.046), (.105, .046), (.092, .061), (-.088, .061), (-.098, .052)]
add("pitch", plate(hop, .062), "carbon", T((0, 0, .055)), .003, 3)
add("pitch", plate([(x*.93, y*.9) for x, y in hop], .004), "anodised", T((0, 0, .088)), .001)
for sy in (-1, 1):
    add("pitch", cube((.062, .0016, .006)), "accent", T((-.004, sy*.0618, .066)), .0006, 1)
    add("pitch", cube((.070, .0012, .012)), "anodised", T((-.004, sy*.0614, .066)), .0006, 1)
    for x in (-.075, .070):
        add("pitch", cyl(.0035, .003, 6), "steel", T((x, sy*.0622, .040), euler=YAX), .0004, 1)
add("pitch", tube(.0125, .0088, .175, 40), "aluminium", T((.2275, 0, .024), euler=XAX), .0004)
add("pitch", tube(.0185, .0125, .040, 40), "anodised", T((.165, 0, .024), euler=XAX), .001)
# speed monitor module (17 mm): split body around the muzzle with light guides
sm = [(-.021, -.020), (-.015, -.026), (.015, -.026), (.021, -.020), (.021, .022), (.013, .030), (-.013, .030), (-.021, .022)]
def ringplate(points, r, t, seg=8):
    """octagonal body with a bore, extruded along +z"""
    n = len(points); sub = 4; outer = []
    for i in range(n):
        a, b = points[i], points[(i+1) % n]
        for k in range(sub): outer.append((a[0]+(b[0]-a[0])*k/sub, a[1]+(b[1]-a[1])*k/sub))
    inner = []
    for x, y in outer:
        d = math.hypot(x, y); inner.append((x/d*r, y/d*r))
    me = bpy.data.meshes.new("rp"); bm = bmesh.new(); rings = []
    for pts, z in ((outer, -t/2), (outer, t/2), (inner, t/2), (inner, -t/2)):
        rings.append([bm.verts.new((x, y, z)) for x, y in pts])
    N = len(outer)
    for a in range(4):
        A, B = rings[a], rings[(a+1) % 4]
        for k in range(N): bm.faces.new((A[k], A[(k+1) % N], B[(k+1) % N], B[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free(); return me
SMX = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # local xy -> yz, z -> x
add("pitch", ringplate(sm, .0092, .052), "plastic", T((.296, 0, .024)) @ SMX, .0012)
for sy in (-1, 1):
    add("pitch", cube((.019, .0014, .0045)), "led", T((.296, sy*.0212, .026)), .0005, 1)
add("pitch", tube(.0125, .0090, .012, 40), "steel", T((.327, 0, .024), euler=XAX), .0008)
add("pitch", cyl(.0089, .002, 24), "plastic", T((.24, 0, .024), euler=XAX))
# VTM camera next to the vision camera
add("pitch", cube((.017, .018, .016)), "plastic", T((.084, -.036, .108)), .003, 3)
add("pitch", tube(.0105, .0085, .010, 32), "anodised", T((.104, -.036, .108), euler=XAX), .0006)
add("pitch", cyl(.0086, .005, 32), "lens", T((.1035, -.036, .108), euler=XAX), .001)
add("pitch", tube(.0125, .0095, .014, 32), "anodised", T((.082, 0, .075), euler=XAX), .0006)
add("pitch", cyl(.0096, .004, 32), "lens", T((.0862, 0, .075), euler=XAX), .001)
# HP light bar module, raised on two posts behind the hopper; readable from front and back
for sy in (-1, 1):
    add("pitch", cube((.004, .005, .024)), "aluminium", T((-.074, sy*.040, .112)), .0008)
add("pitch", cube((.0105, .072, .0115)), "plastic", T((-.074, 0, .143)), .0025, 3)
for sx in (-1, 1):
    bar = cube((.0008, .064, .0058))
    add("pitch", bar, "hpbar", T((-.074 + sx*.0108, 0, .143)))
add("pitch", cube((.006, .064, .0006)), "hpbar", T((-.074, 0, .1548)))

# --------------------------------------------------------------- small armor module, real proportions
# local frame: x = face normal, y = width, z = up; face plane at x=0
aw, ah = .0675, .0625
def rounded(w, h, r, t, n=5):
    pts = []
    for cx, cy, a0 in ((w-r, h-r, 0), (-w+r, h-r, 90), (-w+r, -h+r, 180), (w-r, -h+r, 270)):
        for k in range(n+1):
            a = math.radians(a0 + 90*k/n); pts.append((cx + r*math.cos(a), cy + r*math.sin(a)))
    return plate(pts, t)
FACE = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
add("armor", rounded(aw, ah, .010, .014), "plastic", T((-.0100, 0, 0)) @ FACE, .0016, 3)
add("armor", rounded(.0555, ah-.003, .006, .0040), "armor", T((-.0020, 0, 0)) @ FACE, .0009, 2)
for sy in (-1, 1):
    add("armor", rounded(.0046, .0285, .0044, .0060), "led", T((-.0010, sy*.0615, 0)) @ FACE, .0008, 2)
    add("armor", rounded(.0072, .034, .005, .0040), "plastic", T((-.0036, sy*.0610, 0)) @ FACE, .0008, 2)
st = bpy.data.meshes.new("sticker")
st.from_pydata([(.00025, -.050, -.050), (.00025, .050, -.050), (.00025, .050, .050), (.00025, -.050, .050)], [], [(0, 1, 2, 3)])
sticker_ob = add("armor", st, "sticker", Matrix.Identity(4))
add("armor", cube((.010, .040, .032)), "anodised", T((-.0265, 0, -.004)), .002)
for sy in (-1, 1):
    for sz in (-1, 1):
        add("armor", cyl(.0030, .0025, 6), "steel", T((-.0175, sy*.048, sz*.048), euler=XAX), .0003, 1)
# mounting arm back to the frame (15 deg up-tilt is applied by the game)
add("armor", cube((.030, .010, .007)), "aluminium", T((-.058, .026, -.012), euler=(0, math.radians(-15), 0)), .001)
add("armor", cube((.030, .010, .007)), "aluminium", T((-.058, -.026, -.012), euler=(0, math.radians(-15), 0)), .001)

# --------------------------------------------------------------- join per group, normals, uv
def join(name):
    obs = groups[name]
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name; ob.data.name = name
    for p in ob.data.polygons: p.use_smooth = True
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(34))
    return ob

parts = {k: join(k) for k in groups}
for k, o in parts.items():
    o.data.calc_loop_triangles(); print(f"group {k}: {len(o.data.loop_triangles)} tris")

def unwrap(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
        while len(o.data.uv_layers): o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name="atlas")
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0012, area_weight=.0, correct_aspect=True)
    bpy.ops.object.mode_set(mode="OBJECT")

ATLAS = {"chassis": ["chassis"], "gimbal": ["yaw", "pitch"], "small": ["wheel", "armor"]}
for a, names in ATLAS.items():
    unwrap([parts[n] for n in names])

# planar uv for the sticker (second set, 0..1 on the number plate) and HP bar (u = 0..1 along y)
for name in ("armor", "pitch"):
    me = parts[name].data
    uv2 = me.uv_layers.new(name="decal")
    names = [m.name for m in me.materials]
    for p in me.polygons:
        n = names[p.material_index]
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if n == "sticker": uv2.data[li].uv = (co.y/.10 + .5, co.z/.10 + .5)
            elif n == "hpbar": uv2.data[li].uv = (co.y/.128 + .5, .5)
            else: uv2.data[li].uv = (0, 0)
    me.uv_layers.active_index = 0

# --------------------------------------------------------------- pose for baking
parts["yaw"].location = (0, 0, .162)
parts["pitch"].location = (0, 0, .252)
wheels = [parts["wheel"]]
WPOS = [(1, 1, 135), (1, -1, 45), (-1, 1, -135), (-1, -1, -45)]
R = .196/math.sqrt(2)
def place_wheel(o, k):
    sx, sy, a = WPOS[k]; o.location = (sx*R, sy*R, -.04373); o.rotation_euler = (0, 0, math.radians(a))
def place_armor(o, k):
    a = k*math.pi/2
    o.matrix_world = Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((.275, 0, .015)) @ Matrix.Rotation(math.radians(-15), 4, "Y")
extra = []
for k in range(4):
    for src, fn in ((parts["wheel"], place_wheel), (parts["armor"], place_armor)):
        if k == 0: fn(src, 0)
        else:
            d = bpy.data.objects.new(f"{src.name}_{k}", src.data); scene.collection.objects.link(d); fn(d, k); extra.append(d)
gl = bpy.data.objects.new("ground", bpy.data.meshes.new("ground"))
gl.data.from_pydata([(-3, -3, -.1202), (3, -3, -.1202), (3, 3, -.1202), (-3, 3, -.1202)], [], [(0, 1, 2, 3)])
scene.collection.objects.link(gl)

# --------------------------------------------------------------- bake AO (R) and edge wear (G)
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"; prefs.get_devices()
for d in prefs.devices: d.use = True
scene.cycles.device = "GPU"
scene.world = bpy.data.worlds.new("w"); scene.world.light_settings.distance = .16
scene.render.bake.margin = 6

def bake(kind, names, size, samples):
    img = bpy.data.images.new(f"{kind}_{names[0]}", size, size, float_buffer=True, is_data=True)
    for m in MATS.values():
        nt = m.node_tree
        n = nt.nodes.get("BAKE") or nt.nodes.new("ShaderNodeTexImage"); n.name = "BAKE"; n.image = img
        nt.nodes.active = n
    scene.cycles.samples = samples
    bpy.ops.object.select_all(action="DESELECT")
    for n in names: parts[n].select_set(True)
    bpy.context.view_layer.objects.active = parts[names[0]]
    for n in names: parts[n].data.uv_layers.active_index = 0
    bpy.ops.object.bake(type="AO" if kind == "ao" else "EMIT", use_clear=True)
    a = np.empty(size*size*4, dtype=np.float32); img.pixels.foreach_get(a)
    return a.reshape(size, size, 4)

def with_wear(fn):
    saved = []
    for m in MATS.values():
        nt = m.node_tree
        out = nt.nodes.get("Material Output")
        link = out.inputs["Surface"].links[0].from_socket
        bev = nt.nodes.new("ShaderNodeBevel"); bev.samples = 8; bev.inputs["Radius"].default_value = .0016
        g = nt.nodes.new("ShaderNodeNewGeometry")
        dot = nt.nodes.new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"
        em = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(bev.outputs[0], dot.inputs[0]); nt.links.new(g.outputs["Normal"], dot.inputs[1])
        sub = nt.nodes.new("ShaderNodeMath"); sub.operation = "SUBTRACT"; sub.inputs[0].default_value = 1
        nt.links.new(dot.outputs["Value"], sub.inputs[1])
        mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 5; mul.use_clamp = True
        nt.links.new(sub.outputs[0], mul.inputs[0])
        nt.links.new(mul.outputs[0], em.inputs["Color"])
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        saved.append((nt, out, link, (bev, g, dot, em, sub, mul)))
    r = fn()
    for nt, out, link, nodes in saved:
        nt.links.new(link, out.inputs["Surface"])
        for n in nodes: nt.nodes.remove(n)
    return r

SIZES = {"chassis": 2048, "gimbal": 2048, "small": 1024}
if "--nobake" not in argv:
    for a, names in ATLAS.items():
        size = SIZES[a]//(4 if FAST else 1)
        t0 = time.time(); ao = bake("ao", names, size, 16 if FAST else 128)
        wear = with_wear(lambda: bake("wear", names, size, 8 if FAST else 48))
        out = np.ones((size, size, 4), np.float32)
        out[..., 0] = np.clip(ao[..., 0], 0, 1); out[..., 1] = np.clip(wear[..., 0], 0, 1); out[..., 2] = 0
        img = bpy.data.images.new(f"map_{a}", size, size, is_data=True)
        img.pixels.foreach_set(out.ravel()); img.file_format = "PNG"
        img.filepath_raw = str(OUT/f"robot_{a}.png"); img.save()
        print(f"baked {time.time()-t0:.0f}s", a, float(ao[..., 0].mean()), float(wear[..., 0].mean()))

# --------------------------------------------------------------- preview
if "--preview" in argv:
    p = argv[argv.index("--preview")+1]
    cd = bpy.data.cameras.new("c"); cam = bpy.data.objects.new("c", cd); scene.collection.objects.link(cam); scene.camera = cam
    cd.lens = 60
    def shoot(eye, tgt, path):
        cam.location = eye
        cam.rotation_euler = (Vector(tgt)-Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = path; bpy.ops.render.render(write_still=True)
    for loc, e, s in (((1.2, -1.2, 1.6), 40, .8), ((-1.4, -.6, 1.0), 25, .6), ((.4, 1.6, .9), 20, .5)):
        l = bpy.data.lights.new("a", "AREA"); l.energy = e; l.size = s
        o = bpy.data.objects.new("a", l); scene.collection.objects.link(o); o.location = loc
        o.rotation_euler = (Vector((0, 0, .1))-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.08, .09, .1, 1)
    scene.render.resolution_x, scene.render.resolution_y = 1280, 860
    scene.cycles.samples = 48; scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    shoot((1.15, -.75, .45), (.03, 0, .08), p)
    shoot((-1.0, .7, .55), (0, 0, .08), p.replace(".png", "_b.png"))

# --------------------------------------------------------------- export at joint origins
for o in extra + [gl]: bpy.data.objects.remove(o)
for n, o in parts.items():
    o.matrix_world = Matrix.Identity(4)
bpy.ops.object.select_all(action="DESELECT")
for m in MATS.values():
    n = m.node_tree.nodes.get("BAKE")
    if n: m.node_tree.nodes.remove(n)
for o in parts.values(): o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/"robot.glb"), export_format="GLB", use_selection=True, export_yup=False,
                          export_apply=True, export_animations=False, export_texcoords=True, export_normals=True,
                          export_materials="EXPORT", export_image_format="NONE")
print("done")
