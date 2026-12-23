"""Low-poly single-material proxies of robot.glb for shadow maps.  blender -b --factory-startup --python tools/blender/build_lod.py"""
from pathlib import Path
import bpy
OUT = Path(__file__).resolve().parents[2]/"public/assets"
RATIO = {"chassis": .16, "wheel": .06, "yaw": .25, "pitch": .13, "armor": .3}
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(OUT/"robot.glb"))
for o in list(bpy.context.scene.objects):
    if o.type != "MESH": continue
    o.data.transform(o.matrix_world); o.matrix_world.identity()       # importer converts to z-up: undo below
    me = o.data; me.materials.clear()
    while len(me.uv_layers): me.uv_layers.remove(me.uv_layers[0])
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.remove_doubles(threshold=2e-4); bpy.ops.object.mode_set(mode="OBJECT")
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = RATIO[o.name.split(".")[0]]
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=str(OUT/"robot_lo.glb"), export_format="GLB", export_yup=True, export_apply=True, export_animations=False, export_normals=False, export_texcoords=False, export_materials="NONE")
for o in bpy.context.scene.objects: print(o.name, len(o.data.polygons), [round(x, 3) for x in o.dimensions])
