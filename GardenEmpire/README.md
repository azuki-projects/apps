# Garden Empire (Roblox Studio)

Three modular RBXLX files. Each is under the 180,000-character limit.

- 01_GardenEmpire_World.rbxlx — prebuilt Workspace: eight garden plots, beds, fences, owner signs, spawn pads, market/sell buildings, NPC display models, trees.
- 02_GardenEmpire_Interface.rbxlx — actual StarterGui HUD and panels, plus LocalScript.
- 03_GardenEmpire_Systems.rbxlx — RemoteEvents and ServerScriptService gameplay script.

Import each file separately in Roblox Studio and copy its service children into your main place:
1. Copy Workspace children from the World file.
2. Copy GardenEmpireUI to StarterGui and GardenEmpireClient to StarterPlayerScripts.
3. Copy GardenEmpireRemotes to ReplicatedStorage and GardenEmpireServer to ServerScriptService.

The world parts and GUI Instances are saved in the RBXLX files, not only generated at runtime.
Publish the experience and enable Game Settings > Security > Enable Studio Access to API Services to test DataStore saving. Test before public release.