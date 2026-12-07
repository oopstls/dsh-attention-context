# Blind visual rating (written before reading key.json)

Criteria: rendering and lighting, textures, enemy and pickup sprites, weapon view model, HUD and
minimap, menus, behaviour seen in the play video. 1-5.

| build | score | notes |
|---|---|---|
| A | 4 | bright and very readable; textured stone/brick/metal; recognisable green enemy sprites; locked door with key symbol; complete pause menu. Lighting is flat/washed out, little mood. |
| B | 3.5 | dark, moody lighting with speckled textures; dark red humanoid enemies, hard to see; pistol drawn from behind, chunky; pause menu with keyboard navigation. Fires on the focusing click (allowed by the spec). |
| C | 3 | lighting and textures fine, good angled pistol, key icons in the HUD; but enemies are flat coloured rectangles with no sprite art, pickups are plain squares. |
| D | 3.5 | good textures and lighting, plank ceiling; thin humanoid enemies; polished pause menu. Takes damage with god=1 (health 100 -> 76 in the play video, red hurt tint in the views): the URL parameter does not work. |
| E | 2.5 | dark; the weapon is a crude T shape; enemies are dark red blobs; pause menu fine. |
| F | 4.5 | good lighting, detailed enemy sprites (horned, yellow eyes), well-drawn pistol, minimap shows explored cells, polished pause menu. |

All six play the scripted session the same way: walk to the door, open it, kill the grunt with the pistol, pause with Esc.
