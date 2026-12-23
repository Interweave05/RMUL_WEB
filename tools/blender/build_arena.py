"""RMUL 1v1 field (1:1, rulebook 2026 fig 4-2..4-4 == 2027 fig 4-4..4-6) inside an indoor venue.

  blender -b --factory-startup --python tools/blender/build_arena.py -- [--fast] [--nobake] [--preview p.png]

Output (public/assets): arena.glb, lm_field.hdr, lm_venue.hdr (irradiance/pi), env.hdr, floor_*.png (then run tools/pack_textures.sh)
z-up metres. Direct light of the four rig spots is real-time in game; everything else is baked here.
"""
import math, random, sys, time, json
from pathlib import Path
import bpy, bmesh
import numpy as np
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[2]; OUT = ROOT/"public/assets"; OUT.mkdir(parents=True, exist_ok=True)
argv = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
FAST = "--fast" in argv
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(7)

# shared with client/render/lights.ts
RIG = [(-1.55, -1.55, 4.3), (1.55, 1.55, 4.3), (-1.55, 1.55, 4.3), (1.55, -1.55, 4.3)]
SPOT_W, SPOT_HALF, SPOT_BLEND = 330.0, 56.0, .55
STAGE = 3.6; HALL_Z = -.34

M = {}
def mat(name, color=(.1, .1, .1), metallic=0., rough=.6, emit=None, strength=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if emit: b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = strength
    M[name] = m; return m
mat("floor", (.055, .057, .060), 0, .62)
mat("tape", (.80, .62, .03), 0, .5)
mat("border", (.030, .031, .033), 0, .5)
mat("cover", (.165, .168, .172), 0, .62)
mat("stage", (.020, .021, .023), 0, .35)
mat("hall", (.030, .031, .034), 0, .28)
mat("wall", (.022, .024, .028), 0, .8)
mat("riser", (.030, .032, .036), 0, .7)
mat("seat", (.020, .028, .045), 0, .6)
mat("truss", (.42, .43, .45), 1, .38)
mat("fixture", (.012, .012, .013), .3, .5)
mat("lamp", (.9, .9, .9), 0, .5, (1.0, .965, .91), 26)
mat("screen", (.0, .0, .0), 0, .4, (.5, .55, .7), 2.0)
mat("sidescreen", (.0, .0, .0), 0, .4, (.5, .55, .7), 1.6)
mat("strip", (.8, .8, .8), 0, .5, (.62, .82, 1.0), 7)
mat("strip_red", (.8, .2, .1), 0, .5, (1.0, .10, .04), 9)
mat("strip_blue", (.1, .3, .8), 0, .5, (.05, .30, 1.0), 9)
mat("glass", (.05, .06, .08), 0, .08)
mat("monitor", (.0, .0, .0), 0, .3, (.35, .55, .9), 3)

# team-coloured gradient on the LED wall for the bounce light
nt = M["screen"].node_tree; b = nt.nodes["Principled BSDF"]
g = nt.nodes.new("ShaderNodeNewGeometry"); s = nt.nodes.new("ShaderNodeSeparateXYZ"); r = nt.nodes.new("ShaderNodeMapRange")
r.inputs["From Min"].default_value, r.inputs["From Max"].default_value = -5, 5
ramp = nt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (1.0, .07, .03, 1); ramp.color_ramp.elements[1].color = (.03, .22, 1.0, 1)
e = ramp.color_ramp.elements.new(.5); e.color = (.30, .30, .36, 1)
nt.links.new(g.outputs["Position"], s.inputs[0]); nt.links.new(s.outputs["X"], r.inputs["Value"])
nt.links.new(r.outputs["Result"], ramp.inputs[0]); nt.links.new(ramp.outputs[0], b.inputs["Emission Color"])

objs = {"field": [], "venue": [], "dressing": []}
def link(me, group, material, loc=(0, 0, 0), rotz=0., bevel=0., seg=2):
    ob = bpy.data.objects.new(material, me); scene.collection.objects.link(ob)
    if bevel:
        md = ob.modifiers.new("b", "BEVEL"); md.width = bevel; md.segments = seg; md.limit_method = "ANGLE"
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        ob.modifiers.clear(); ob.data = me
    ob.data.transform(Matrix.Translation(loc) @ Matrix.Rotation(rotz, 4, "Z"))
    ob.data.materials.clear(); ob.data.materials.append(M[material])
    objs[group].append(ob); return ob
def cube(h, skip_bottom=False):
    me = bpy.data.meshes.new("c"); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2)
    for v in bm.verts: v.co = Vector((v.co.x*h[0], v.co.y*h[1], v.co.z*h[2]))
    if skip_bottom: bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.9], context="FACES")
    bm.to_mesh(me); bm.free(); return me
def quad(a, b, c, d):
    me = bpy.data.meshes.new("q"); me.from_pydata([a, b, c, d], [], [(0, 1, 2, 3)]); return me
def rod(p, q, rad, seg=8):
    p, q = Vector(p), Vector(q); d = q-p
    me = bpy.data.meshes.new("r"); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=seg, radius1=rad, radius2=rad, depth=d.length)
    bm.transform(Matrix.Translation((p+q)/2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4())
    bm.to_mesh(me); bm.free(); return me

# ---------------------------------------------------------------- field
link(quad((-2.5, -2.5, 0), (2.5, -2.5, 0), (2.5, 2.5, 0), (-2.5, 2.5, 0)), "field", "floor")
for x, y in ((2.0, -2.0), (-2.0, 2.0)):          # 1 x 1 m start zones: yellow L tape on the two inner edges
    sx = 1 if x > 0 else -1; sy = 1 if y > 0 else -1
    ix, iy = x - sx*.5, y - sy*.5
    link(quad(*[(ix+a*.02, y+b_*.5, .0012) for a, b_ in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), "field", "tape")
    link(quad(*[(x+a*.5, iy+b_*.02, .0012) for a, b_ in ((-1, -1), (1, -1), (1, 1), (-1, 1))]), "field", "tape")
W, H = .30, .25
for k in range(4):                                 # border modules, mitred by simple overlap along one axis
    ang = k*math.pi/2
    for i, (a, b_) in enumerate(((-2.8, -.934), (-.934, .934), (.934, 2.5))):
        me = cube(((b_-a)/2-.0008, W/2, H/2), True)
        ob = link(me, "field", "border", (0, 0, 0), 0, .006, 2)
        ob.data.transform(Matrix.Rotation(ang, 4, "Z") @ Matrix.Translation(((a+b_)/2, 2.5+W/2, H/2)))
        for x in (a+.12, b_-.12):
            ob = link(cube((.03, .012, .0015)), "dressing", "fixture")
            ob.data.transform(Matrix.Rotation(ang, 4, "Z") @ Matrix.Translation((x, 2.56, H+.001)))
PROFILE = [(-.600, .050), (-.475, -.075), (.325, -.075), (.450, -.200), (.600, -.050), (.475, .075), (-.325, .075), (-.450, .200)]
ca = math.cos(math.pi/4)
tip = PROFILE[4]; first = (2.066-2.5-(ca*tip[0]-ca*tip[1]), 2.5-2.050-(ca*tip[0]+ca*tip[1]))
for c in (first, (-first[0], -first[1])):
    me = bpy.data.meshes.new("cover"); bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in PROFILE]); r_ = bmesh.ops.extrude_face_region(bm, geom=[f])
    for e in r_["geom"]:
        if isinstance(e, bmesh.types.BMVert): e.co.z = .42
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -.9], context="FACES")
    bm.to_mesh(me); bm.free()
    link(me, "field", "cover", (c[0], c[1], 0), math.pi/4, .006, 3)

# ---------------------------------------------------------------- venue
S = STAGE
link(quad((-S, -S, -.004), (S, -S, -.004), (S, S, -.004), (-S, S, -.004)), "venue", "stage")
for k in range(4):
    R_ = Matrix.Rotation(k*math.pi/2, 4, "Z")
    ob = link(quad((-S, S, HALL_Z), (S, S, HALL_Z), (S, S, -.004), (-S, S, -.004)), "venue", "stage"); ob.data.flip_normals(); ob.data.transform(R_)
    ob = link(cube((S, .008, .010)), "dressing", "strip"); ob.data.transform(R_ @ Matrix.Translation((0, S+.004, -.035)))
HX, HY, HT = 11.5, 10.5, 7.2
link(quad((-HX, -HY, HALL_Z), (HX, -HY, HALL_Z), (HX, HY, HALL_Z), (-HX, HY, HALL_Z)), "venue", "hall")
walls = [((-HX, HY), (HX, HY)), ((HX, HY), (HX, -HY)), ((HX, -HY), (-HX, -HY)), ((-HX, -HY), (-HX, HY))]
for a, b_ in walls:
    link(quad((*a, HALL_Z), (*b_, HALL_Z), (*b_, HT), (*a, HT)), "venue", "wall")
    n = 12
    for i in range(1, n):                          # acoustic ribs
        x = a[0]+(b_[0]-a[0])*i/n; y = a[1]+(b_[1]-a[1])*i/n
        ob = link(cube((.05, .05, (HT-HALL_Z)/2)), "dressing", "riser", (x*.995, y*.995, (HT+HALL_Z)/2))
link(quad((-HX, HY, HT), (HX, HY, HT), (HX, -HY, HT), (-HX, -HY, HT)), "venue", "wall")
# stands on -x, +x, -y : 5 rows
ROWS, RD, RH, DIST = 5, .85, .40, 5.6
def stand(rot, half):
    R_ = Matrix.Rotation(rot, 4, "Z")
    for r_ in range(ROWS):
        y0 = DIST + r_*RD; z1 = HALL_Z + (r_+1)*RH - .1
        for q in (quad((-half, y0, z1), (half, y0, z1), (half, y0+RD, z1), (-half, y0+RD, z1)),
                  quad((-half, y0, z1-RH if r_ else HALL_Z), (half, y0, z1-RH if r_ else HALL_Z), (half, y0, z1), (-half, y0, z1))):
            ob = link(q, "venue", "riser"); ob.data.transform(R_)
        n = int(half*2/.56)
        for i in range(n):
            x = -half + .28 + i*.56
            ob = link(cube((.20, .19, .022)), "dressing", "seat"); ob.data.transform(R_ @ Matrix.Translation((x, y0+.44, z1+.40)))
            ob = link(cube((.20, .018, .20)), "dressing", "seat"); ob.data.transform(R_ @ Matrix.Translation((x, y0+.65, z1+.63)) @ Matrix.Rotation(-.12, 4, "X"))
        ob = link(cube((half, .006, .006)), "dressing", "strip"); ob.data.transform(R_ @ Matrix.Translation((0, y0-.004, z1-.02)))
    ob = link(quad((-half, DIST+ROWS*RD, HALL_Z), (half, DIST+ROWS*RD, HALL_Z), (half, DIST+ROWS*RD, HT*.55), (-half, DIST+ROWS*RD, HT*.55)), "dressing", "wall"); ob.data.transform(R_)
stand(math.pi, 5.6); stand(math.pi/2, 4.6); stand(-math.pi/2, 4.6)
# LED wall (+y) and side screens
def screen(name, w, h, m):
    q = quad((-w/2, 0, -h/2), (w/2, 0, -h/2), (w/2, 0, h/2), (-w/2, 0, h/2))
    ob = link(q, "dressing", name); ob.data.transform(m)
    uv = ob.data.uv_layers.new(name="atlas"); ob.name = name
    for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[i].uv = c
    f = link(cube((w/2+.07, .05, h/2+.07)), "dressing", "fixture"); f.data.transform(m @ Matrix.Translation((0, .06, 0)))
    return ob
sc = [screen("screen", 9.6, 3.0, Matrix.Translation((0, 7.4, 2.55)))]
for sx in (-1, 1):
    sc.append(screen("sidescreen", 3.0, 1.7, Matrix.Translation((sx*8.4, 5.9, 2.6)) @ Matrix.Rotation(-sx*math.radians(38), 4, "Z")))
# operator booths left/right of the wall
for sx, team in ((-1, "red"), (1, "blue")):
    R_ = Matrix.Translation((sx*4.55, 5.35, HALL_Z)) @ Matrix.Rotation(-sx*math.radians(14), 4, "Z")
    def put(me, mtl, m, bv=0.):
        ob = link(me, "dressing", mtl, bevel=bv); ob.data.transform(R_ @ m); return ob
    T = Matrix.Translation
    put(cube((1.05, .75, .05)), "fixture", T((0, 0, .05)))
    put(cube((1.05, .75, .04)), "fixture", T((0, 0, 1.96)))
    for x in (-1.02, 1.02):
        for y in (-.72, .72): put(cube((.03, .03, .95)), "fixture", T((x, y, 1.0)))
        put(cube((.008, .72, .92)), "glass", T((x, 0, 1.0)))
    put(cube((1.0, .012, .95)), "wall", T((0, .74, 1.0)))
    put(cube((.85, .28, .02)), "fixture", T((0, -.32, .78)), .004)
    put(cube((.30, .018, .18)), "fixture", T((0, -.30, 1.06)), .004)
    put(quad((-.28, 0, -.16), (.28, 0, -.16), (.28, 0, .16), (-.28, 0, .16)), "monitor", T((0, -.279, 1.06)) @ Matrix.Rotation(math.pi, 4, "Z"))
    put(cube((1.03, .012, .03)), "strip_"+team, T((0, -.755, 1.96)))
    put(cube((1.03, .012, .015)), "strip_"+team, T((0, -.755, .10)))
    for x in (-1.04, 1.04): put(cube((.012, .012, .92)), "strip_"+team, T((x, -.75, 1.0)))
# truss: box truss ring + posts
def truss(p, q, w=.15):
    p, q = Vector(p), Vector(q); d = (q-p).normalized(); L = (q-p).length
    up = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0)); s_ = d.cross(up).normalized(); u = s_.cross(d)
    cor = [s_*a*w+u*b_*w for a, b_ in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for c in cor: link(rod(p+c, q+c, .024), "dressing", "truss")
    n = max(2, round(L/(2.0*w*1.3)))
    for i in range(n):
        a, b_ = p+d*L*i/n, p+d*L*(i+1)/n
        for j in range(4): link(rod(a+cor[j], b_+cor[(j+1) % 4], .010, 5), "dressing", "truss")
TZ, TR = 4.75, 3.9
C = [(-TR, -TR), (TR, -TR), (TR, TR), (-TR, TR)]
for i in range(4):
    a, b_ = C[i], C[(i+1) % 4]
    truss((*a, TZ), (*b_, TZ)); truss((*a, HALL_Z), (*a, TZ-.15))
for y in (-1.55, 1.55): truss((-TR, y, TZ), (TR, y, TZ), .11)
for x, y, z in RIG:                                # soft panels
    link(cube((.62, .34, .05)), "dressing", "fixture", (x, y, z+.10), 0, .01)
    link(quad((x-.58, y-.30, z+.045), (x-.58, y+.30, z+.045), (x+.58, y+.30, z+.045), (x+.58, y-.30, z+.045)), "dressing", "lamp")
for i in range(4):                                 # moving heads on the ring truss
    for t in (.2, .4, .6, .8):
        a, b_ = Vector((*C[i], TZ-.2)), Vector((*C[(i+1) % 4], TZ-.2)); p = a.lerp(b_, t)
        link(cube((.07, .07, .04)), "dressing", "fixture", (p.x, p.y, p.z-.02), 0, .006)
        ob = link(rod((p.x, p.y, p.z-.10), tuple(Vector(p)-Vector((p.x*.045, p.y*.045, .36))), .075, 16), "dressing", "fixture")
# spectators: one seated figure, instanced by the client
def person(name, arms):
    bm = bmesh.new()
    def ell(c, r_, seg=10, ring=7):
        res = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=ring, radius=1)
        for v in res["verts"]: v.co = Vector((v.co.x*r_[0]+c[0], v.co.y*r_[1]+c[1], v.co.z*r_[2]+c[2]))
    def limb(p, q, a, b_):
        p, q = Vector(p), Vector(q); d = q-p
        m = Matrix.Translation((p+q)/2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=a, radius2=b_, depth=d.length, matrix=m)
    ell((0, 0, .78), (.095, .105, .125)); limb((0, .01, .60), (0, 0, .70), .05, .05)
    ell((0, .02, .34), (.175, .125, .30)); ell((0, .01, .52), (.205, .105, .11)); ell((0, 0, .08), (.17, .16, .11))
    for s_ in (-1, 1):
        limb((s_*.09, 0, .07), (s_*.11, -.42, .06), .085, .06); limb((s_*.11, -.42, .06), (s_*.11, -.44, -.36), .058, .045)
        sh = (s_*.20, .01, .55)
        if arms: limb(sh, (s_*.30, -.10, .78), .048, .040); limb((s_*.30, -.10, .78), (s_*.22, -.14, 1.04), .040, .034); ell((s_*.21, -.14, 1.09), (.04, .04, .055), 6, 5)
        else: limb(sh, (s_*.25, -.08, .28), .048, .040); limb((s_*.25, -.08, .28), (s_*.08, -.30, .20), .040, .034)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob); me.materials.append(M["riser"]); return ob
people = [person("person_sit", False), person("person_cheer", True)]
for p in people: p.hide_render = True

# ---------------------------------------------------------------- merge dressing by material, field/venue into atlases
def join(obs, name, smooth=30):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    for p in o.data.polygons: p.use_smooth = True
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(smooth)); return o
ATL = {}
for k in ("field", "venue"):
    o = join(objs[k], k); ATL[k] = o
    while len(o.data.uv_layers): o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name="lightmap")
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.004)
    bpy.ops.object.mode_set(mode="OBJECT")
dress = {}
for o in objs["dressing"]:
    dress.setdefault(o.data.materials[0].name, []).append(o)
final = [ATL["field"], ATL["venue"]]
for n, l in dress.items():
    if n == "sidescreen":
        final += l
    else: final.append(join(l, n))
for o in final+people:
    o.data.calc_loop_triangles(); print(f"{o.name}: {len(o.data.loop_triangles)} tris")

# ---------------------------------------------------------------- lights, cycles
spots = []
for i, (x, y, z) in enumerate(RIG):
    l = bpy.data.lights.new(f"rig{i}", "SPOT"); l.energy = SPOT_W; l.spot_size = math.radians(2*SPOT_HALF); l.spot_blend = SPOT_BLEND
    l.color = (1, .965, .91); l.shadow_soft_size = .25
    o = bpy.data.objects.new(f"rig{i}", l); scene.collection.objects.link(o); o.location = (x, y, z)
    o.rotation_euler = (Vector((x*.15, y*.15, 0))-Vector((x, y, z))).to_track_quat("-Z", "Y").to_euler(); spots.append(o)
scene.render.engine = "CYCLES"
pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
for d in pr.devices: d.use = True
scene.cycles.device = "GPU"
w = bpy.data.worlds.new("w"); scene.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (.010, .012, .016, 1)
scene.cycles.max_bounces = 6; scene.cycles.sample_clamp_indirect = 8

def save_hdr(arr, path):
    """Radiance RGBE, uncompressed scanlines, top row first."""
    h, wd, _ = arr.shape; a = np.maximum(arr[::-1, :, :3], 0).astype(np.float32); m = a.max(axis=2)
    mant, ex = np.frexp(m); sc_ = np.where(m > 1e-32, mant*256.0/np.maximum(m, 1e-32), 0)
    out = np.zeros((h, wd, 4), np.uint8); out[..., :3] = np.clip(a*sc_[..., None], 0, 255).astype(np.uint8)
    out[..., 3] = np.where(m > 1e-32, ex+128, 0).astype(np.uint8)
    with open(path, "wb") as f:
        f.write(b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n"+f"-Y {h} +X {wd}\n".encode()); f.write(out.tobytes())

def blur(a, mask, r_):
    """mask-aware box blur x2 to clean Monte-Carlo noise without bleeding between islands"""
    def box(x):
        for ax in (0, 1):
            c = np.cumsum(np.pad(x, [(r_+1, r_) if i == ax else (0, 0) for i in range(x.ndim)], mode="edge"), axis=ax)
            hi = np.take(c, range(2*r_+1, c.shape[ax]), axis=ax); lo = np.take(c, range(0, c.shape[ax]-2*r_-1), axis=ax)
            x = (hi-lo)/(2*r_+1)
        return x
    m = mask.astype(np.float64)[..., None]; x = a.astype(np.float64)*m
    for _ in range(2): x, m = box(x), box(m)
    return np.where(m > 1e-4, x/np.maximum(m, 1e-4), a)

def bake(ob, size, samples, passes):
    img = bpy.data.images.new("lm", size, size, float_buffer=True, is_data=True)
    for m in ob.data.materials:
        n = m.node_tree.nodes.get("BAKE") or m.node_tree.nodes.new("ShaderNodeTexImage"); n.name = "BAKE"; n.image = img; m.node_tree.nodes.active = n
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    scene.cycles.samples = samples; scene.render.bake.margin = 0
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=passes, use_clear=True)
    a = np.empty(size*size*4, np.float32); img.pixels.foreach_get(a); bpy.data.images.remove(img)
    return a.reshape(size, size, 4)

EM = [m for m in M.values() if m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value > 0]
STR = {m.name: m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value for m in EM}
def emissive(on):
    for m in EM: m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = STR[m.name] if on else 0
def rig(on):
    for o in spots: o.hide_render = not on

if "--nobake" not in argv and "--tiles" not in argv:
    for k, size, spp in (("field", 1024, 384), ("venue", 1024, 256)):
        if FAST: size //= 4; spp = 48
        t0 = time.time()
        rig(True); emissive(False); a = bake(ATL[k], size, spp, {"INDIRECT"})
        rig(False); emissive(True); M["lamp"].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0
        b_ = bake(ATL[k], size, spp, {"DIRECT", "INDIRECT"}); emissive(True); rig(True)
        mask = a[..., 3] > .5 if a[..., 3].min() < .5 else (a[..., :3].sum(2)+b_[..., :3].sum(2)) > 0
        tot = a[..., :3]+b_[..., :3]
        tot = blur(tot, mask, 1 if FAST else 2)
        for _ in range(6):                          # dilate islands
            m = mask; acc = np.zeros_like(tot); cnt = np.zeros(m.shape)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                mm = np.roll(m, (dx, dy), (0, 1)); acc += np.roll(tot, (dx, dy), (0, 1))*mm[..., None]; cnt += mm
            fill = (~m) & (cnt > 0); tot[fill] = acc[fill]/cnt[fill][:, None]; mask = m | fill
        save_hdr(tot, OUT/f"lm_{k}.hdr"); print(f"lightmap {k} {time.time()-t0:.0f}s mean {tot[mask].mean():.4f} max {tot.max():.2f}", flush=True)
    # panorama for image based lighting, seen from robot height; covers hidden via a clipped copy
    t0 = time.time()
    cd = bpy.data.cameras.new("pano"); cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"; cd.clip_start = .02
    cam = bpy.data.objects.new("pano", cd); scene.collection.objects.link(cam); cam.location = (0, 0, .55); cam.rotation_euler = (math.pi/2, 0, 0)
    scene.camera = cam; scene.render.resolution_x, scene.render.resolution_y = (512, 256) if FAST else (1024, 512)
    scene.cycles.samples = 64 if FAST else 256; scene.cycles.use_denoising = True
    me = ATL["field"].data; keep = me.copy(); bm = bmesh.new(); bm.from_mesh(me); ci = [m.name for m in me.materials].index("cover")
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == ci], context="FACES"); bm.to_mesh(me); bm.free()
    scene.view_settings.view_transform = "Raw"
    scene.render.image_settings.file_format = "OPEN_EXR"; scene.render.image_settings.color_depth = "32"
    scene.render.filepath = "/tmp/rm_env.exr"; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load("/tmp/rm_env.exr"); im.colorspace_settings.name = "Non-Color"
    a = np.empty(im.size[0]*im.size[1]*4, np.float32); im.pixels.foreach_get(a); save_hdr(a.reshape(im.size[1], im.size[0], 4), OUT/"env.hdr")
    ATL["field"].data = keep; print(f"env {time.time()-t0:.0f}s", flush=True)

# ---------------------------------------------------------------- tileable speckled rubber (1 m tile)
def tiles(N, seed):
    rng = np.random.default_rng(seed); yy, xx = np.mgrid[0:N, 0:N]/N
    def vor(cells, rs):
        r_ = np.random.default_rng(rs); jx, jy, val = r_.random((cells, cells)), r_.random((cells, cells)), r_.random((cells, cells))
        gx, gy = xx*cells, yy*cells; ix, iy = gx.astype(int), gy.astype(int); d1 = np.full((N, N), 9.); v = np.zeros((N, N))
        for a in (-1, 0, 1):
            for b_ in (-1, 0, 1):
                cx, cy = (ix+a) % cells, (iy+b_) % cells
                d = np.hypot(ix+a+jx[cy, cx]-gx, iy+b_+jy[cy, cx]-gy); m = d < d1; d1 = np.where(m, d, d1); v = np.where(m, val[cy, cx], v)
        return d1, v
    def noise(c, rs):
        r_ = np.random.default_rng(rs).random((c, c)); gx, gy = xx*c, yy*c; ix, iy = gx.astype(int), gy.astype(int)
        fx, fy = gx-ix, gy-iy; fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy); p = lambda a, b_: r_[(iy+b_) % c, (ix+a) % c]
        return (p(0, 0)*(1-fx)+p(1, 0)*fx)*(1-fy)+(p(0, 1)*(1-fx)+p(1, 1)*fx)*fy
    d1, v1 = vor(230, seed); cl = noise(5, seed+2)*.6+noise(13, seed+3)*.4
    grain = rng.random((N, N))
    fleck = np.where(v1 > .90-cl*.07, .06+.15*(v1*7 % 1), 0)
    alb = .043+.018*cl+fleck*(d1 < .52)+(grain-.5)*.012
    hgt = (1-np.clip(d1/.75, 0, 1))*.55+grain*.25+noise(40, seed+4)*.3
    gxh, gyh = np.roll(hgt, -1, 1)-np.roll(hgt, 1, 1), np.roll(hgt, -1, 0)-np.roll(hgt, 1, 0)
    n = np.dstack([-gxh*.55, -gyh*.55, np.ones_like(hgt)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    rough = np.clip(.56+(cl-.5)*.22+(v1-.5)*.12+(grain-.5)*.08, .3, .95)
    return alb, n, rough
def png(arr, path, srgb):
    h, wd, _ = arr.shape; a = np.ones((h, wd, 4), np.float32); a[..., :3] = arr
    if srgb: a[..., :3] = np.where(a[..., :3] <= .0031308, a[..., :3]*12.92, 1.055*np.maximum(a[..., :3], 1e-9)**(1/2.4)-.055)
    im = bpy.data.images.new("t", wd, h, is_data=True); im.pixels.foreach_set(np.clip(a, 0, 1).ravel()); im.file_format = "PNG"; im.filepath_raw = str(path); im.save()
alb, nrm, rgh = tiles(1024, 11)
png(np.dstack([alb*1.0, alb*1.01, alb*1.04]), OUT/"floor_albedo.png", True)
png(np.dstack([nrm[..., 0]*.5+.5, nrm[..., 1]*.5+.5, rgh]), OUT/"floor_nr.png", False)   # normal.xy + roughness

if "--preview" in argv:
    p = argv[argv.index("--preview")+1]
    cd = bpy.data.cameras.new("v"); cam = bpy.data.objects.new("v", cd); scene.collection.objects.link(cam); scene.camera = cam; cd.lens = 22
    scene.view_settings.view_transform = "AgX"; scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_depth = "8"
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720; scene.cycles.samples = 48; scene.cycles.use_denoising = True
    for i, (eye, tgt) in enumerate((((3.2, -4.6, 2.3), (-.3, .8, .4)), ((2.0, -2.0, .46), (-.5, 1.5, .4)))):
        cam.location = eye; cam.rotation_euler = (Vector(tgt)-Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = p.replace(".png", f"_{i}.png"); bpy.ops.render.render(write_still=True)

for m in M.values():
    n = m.node_tree.nodes.get("BAKE")
    if n: m.node_tree.nodes.remove(n)
bpy.ops.object.select_all(action="DESELECT")
for o in final+people: o.hide_render = False; o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/"arena.glb"), export_format="GLB", use_selection=True, export_yup=False,
                          export_apply=True, export_animations=False, export_lights=False, export_image_format="NONE")
print("arena done")
