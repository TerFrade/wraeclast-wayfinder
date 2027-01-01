-- Starts Path of Building (PoB) without a window. engine-host.ts runs this file in the PoB folder "src".
-- It changes no PoB file. It returns one function: (method name, JSON input) -> JSON output.

local userDir = ...

io.stdout:setvbuf("no")
arg = {}
package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;./?.lua"
package.cpath = "../runtime/?.dll"

-- PoB can write only in the temporary folder, and it cannot start a program.
local open = io.open
function io.open(path, mode)
	if mode and mode:find("[wa+]") and (path:sub(1, #userDir + 1) ~= userDir .. "/" or path:find("..", 1, true)) then
		error("PoB tried to write outside the temporary folder: " .. tostring(path), 2)
	end
	return open(path, mode)
end
local function blocked(name)
	return function()
		error("PoB tried to use " .. name, 2)
	end
end
io.popen, io.output = blocked("io.popen"), blocked("io.output")
os.execute, os.remove, os.rename = blocked("os.execute"), blocked("os.remove"), blocked("os.rename")

-- The PoB file with the empty window functions gives "" for each folder. Then PoB would use the root of the drive for its settings.
local runFile = dofile
function dofile(name)
	local result = runFile(name)
	if name == "_SimpleGraphic.def.lua" then
		function GetScriptPath() return userDir end
		function GetUserPath() return userDir end
	end
	return result
end

local function check(ok, ...)
	if not ok then error((...), 0) end
	-- PoB catches its own errors and shows them in a message window.
	if __mainObject__ and __mainObject__.promptMsg then
		error("PoB shows an error: " .. __mainObject__.promptMsg, 0)
	end
	return ...
end

check(xpcall(runFile, debug.traceback, "HeadlessWrapper.lua"))
local dkjson = require("dkjson")
local methods = {}

-- PoB lets the memory grow to four times the memory in use. This value keeps the process smaller.
collectgarbage("setpause", 200)
local TREE_VERSION = "1_0"

local function element(name, attrib, ...)
	local node = { elem = name, attrib = {}, ... }
	for key, value in pairs(attrib) do node.attrib[key] = tostring(value) end
	return node
end

-- One of our IDs can have more than one PoB record. Then the skill ID of our data selects the record. There is no search by name.
local function findGem(entry)
	for _, gem in pairs(data.gemsByGameId[entry.id] or {}) do
		if gem.grantedEffectId == entry.skillId then return gem end
	end
	error("PoB does not know the ID " .. entry.id .. " with the skill " .. entry.skillId .. ".", 0)
end

local function configElement(input)
	local configSet = element("ConfigSet", { id = 1, title = "Default" })
	for name, value in pairs(input.settings) do
		table.insert(configSet, element("Input", { name = name, [type(value)] = value }))
	end
	if #input.modifierLines > 0 then
		table.insert(configSet, element("CustomModifierBlock", { title = "Default", enabled = true }, table.concat(input.modifierLines, "\n")))
	end
	return element("Config", { activeConfigSet = 1 }, configSet)
end

local function buildXml(input)
	local classId = main:LoadTree(TREE_VERSION).classNameMap[input.characterClass]
	if not classId then error("PoB does not know the class " .. input.characterClass .. ".", 0) end
	local group = element("Skill", { enabled = true, mainActiveSkill = 1 })
	for _, entry in ipairs(input.gems) do
		local gem = findGem(entry)
		table.insert(group, element("Gem", { gemId = gem.gameId, variantId = gem.variantId, level = entry.level, quality = 0, enabled = true, count = 1 }))
	end
	local items = element("Items", { activeItemSet = 1 })
	local itemSet = element("ItemSet", { id = 1 })
	if input.weapon then
		local base = data.itemBases[input.weapon]
		if not base then error("PoB does not know the weapon base " .. input.weapon .. ".", 0) end
		local implicits = {}
		for line in (base.implicit or ""):gmatch("[^\n]+") do table.insert(implicits, line) end
		table.insert(items, element("Item", { id = 1 }, "Rarity: NORMAL\n" .. base.name .. "\nBase Type Id: " .. input.weapon .. "\nQuality: 0\nImplicits: " .. #implicits .. "\n" .. table.concat(implicits, "\n")))
		table.insert(itemSet, element("Slot", { name = "Weapon 1", itemId = 1 }))
	end
	table.insert(items, itemSet)
	local text, problem = common.xml.ComposeXML(element("PathOfBuilding2", {},
		element("Build", { targetVersion = liveTargetVersion, level = input.characterLevel, mainSocketGroup = 1, characterLevelAutoMode = false }),
		element("Tree", { activeSpec = 1 }, element("Spec", { treeVersion = TREE_VERSION, classId = classId, ascendClassId = 0, nodes = "" })),
		element("Skills", { activeSkillSet = 1 }, element("SkillSet", { id = 1 }, group)),
		items, configElement(input)))
	if not text then error(problem, 0) end
	return text
end

local DAMAGE_TYPES = { "Physical", "Lightning", "Cold", "Fire", "Chaos" }

-- JSON has no infinite number. A value that is not a normal number is not a result.
local function number(value)
	if type(value) == "number" and value == value and value > -math.huge and value < math.huge then return value end
end

-- An attack has its hit values in the table of the main hand.
local function readValues(env, skill)
	local out = env.player.output
	local hand = skill.activeEffect.statSet.skillFlags.attack and out.MainHand or out
	local hit, resistances, beforeCap, maximumHit = {}, {}, {}, {}
	for _, name in ipairs(DAMAGE_TYPES) do
		local min, max = number(hand[name .. "StoredHitMin"]), number(hand[name .. "StoredHitMax"])
		if min and max and max > 0 then hit[name:lower()] = { min = min, max = max } end
		if name ~= "Physical" then
			resistances[name:lower()] = number(out[name .. "Resist"])
			beforeCap[name:lower()] = number(out[name .. "ResistTotal"])
		end
		maximumHit[name:lower()] = number(out[name .. "MaximumHitTaken"])
	end
	return {
		hit = hit,
		averageHit = number(hand.AverageHit),
		-- PoB lowers CritChance by the chance to miss. This value is before that step.
		critChance = number(hand.PreEffectiveCritChance),
		hitChance = number(hand.HitChance),
		-- The speed of one use, and the uses each second. A cooldown limits only the second one.
		speed = number(hand.CastRate),
		usesPerSecond = number(hand.Speed),
		hitDps = number(out.TotalDPS),
		damageOverTimeDps = number(out.TotalDot),
		igniteDps = number(out.IgniteDPS),
		-- Hits and all damage over time together.
		allDps = number(out.CombinedDPS),
		manaCost = number(out.ManaCost),
		manaCostPerSecond = number(out.ManaPerSecondCost),
		cooldown = number(out.Cooldown),
		duration = number(out.Duration),
		primaryArea = number(out.AreaOfEffectRadiusMetres),
		secondaryArea = number(out.AreaOfEffectRadiusSecondaryMetres),
		projectiles = skill.activeEffect.statSet.skillFlags.projectile and number(out.ProjectileCount) or nil,
		life = number(out.Life),
		mana = number(out.Mana),
		manaRegen = number(out.ManaRegenRecovery),
		energyShield = number(out.EnergyShield),
		resistances = resistances,
		resistancesBeforeCap = beforeCap,
		maximumHit = maximumHit,
	}
end

-- The first check: PoB skips a stat with no entry in its map, and an empty entry has no effect.
local function readStats(env, skill)
	local stats = {}
	for index, effect in ipairs(skill.effectList) do
		local granted = effect.grantedEffect
		for _, set in ipairs(index == 1 and { effect.statSet.statSet } or granted.statSets) do
			for stat, value in pairs(calcLib.buildSkillInstanceStats(effect, granted, set, env.useAltGemQualityStats)) do
				local map = set.statMap[stat]
				if not map or next(map) == nil then
					table.insert(stats, { skillId = granted.id, stat = stat, value = value, map = map and "empty" or "none" })
				end
			end
		end
	end
	table.sort(stats, function(a, b) return a.skillId .. a.stat < b.skillId .. b.stat end)
	return stats
end

-- Lines of an item that describe the item and are not modifiers. Some of them have a private ID. PoB lists them as text that it does not understand.
local ITEM_HEADERS = {}
for _, name in ipairs({ "Base ID", "Implicits", "Item Level", "LevelReq", "Limited to", "Prefix", "Quality", "Rare Name Word IDs", "Rune", "Sockets", "Suffix", "Unique ID", "UniqueID" }) do ITEM_HEADERS[name] = true end

local function unreadLines(node)
	local unread = {}
	for index, line in ipairs(node.sd or {}) do
		local mod = node.mods and node.mods[index]
		if not mod or not mod.list or mod.extra then table.insert(unread, line) end
	end
	return unread
end

-- The second check: the text that PoB does not fully understand.
local function readTexts()
	local texts = {}
	local function add(source, line) table.insert(texts, { source = source, line = line }) end
	for _, block in ipairs(build.configTab.configSets[1].customModsList) do
		for line in block.text:gmatch("[^\n]+") do
			line = line:match("^%s*(.-)%s*$")
			local mods, extra = modLib.parseMod(line)
			if line ~= "" and (not mods or extra) then add("extra line", line) end
		end
	end
	for _, item in pairs(build.itemsTab.items) do
		for _, list in ipairs({ "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines", "classRequirementModLines", "buffModLines" }) do
			for _, line in ipairs(item[list] or {}) do
				if line.extra and not ITEM_HEADERS[line.line:match("^([%a ]+): ")] then add("item " .. item.name, line.line) end
			end
		end
	end
	for _, node in pairs(build.spec.allocNodes) do
		for _, line in ipairs(unreadLines(node)) do add("passive " .. node.dn, line) end
	end
	table.sort(texts, function(a, b) return a.source .. a.line < b.source .. b.line end)
	return texts
end

-- Each option of PoB that has a value, and if PoB shows the option for this setup. Also the options that it shows and that are off.
local function readSettings()
	local tab, settings, off = build.configTab, {}, {}
	for name, control in pairs(tab.varControls) do
		local value = tab.input[name]
		if value == nil then value = tab.placeholder[name] end
		if value ~= nil and value ~= "" then
			table.insert(settings, { name = name, value = value, shown = control:IsShown() and true or false })
		elseif control:IsShown() then
			table.insert(off, name)
		end
	end
	table.sort(settings, function(a, b) return a.name < b.name end)
	table.sort(off)
	return settings, off
end

local function names(list, name)
	local result = {}
	for _, entry in pairs(list) do table.insert(result, name(entry)) end
	table.sort(result)
	return result
end

local function readResult()
	local env = build.calcsTab.mainEnv
	local skill = env.player.mainSkill
	local active = skill.activeEffect
	local set = active.statSet.statSet
	local weapon = build.itemsTab.items[build.itemsTab.slots["Weapon 1"].selItemId]
	local settings, off = readSettings()
	return {
		skillId = active.grantedEffect.id,
		gemLevel = active.level,
		statSet = set.label or active.grantedEffect.name,
		disabled = skill.activeEffect.statSet.skillFlags.disable and (skill.disableReason or "no reason") or nil,
		supports = names({ unpack(skill.effectList, 2) }, function(effect) return effect.grantedEffect.id end),
		class = build.spec.curClassName,
		characterLevel = build.characterLevel,
		treeVersion = build.spec.treeVersion,
		passives = names(build.spec.allocNodes, function(node) return node.dn .. (node.isQuestReward and " (quest reward)" or "") end),
		weapon = weapon and { id = weapon.base.id, quality = weapon.quality, rarity = weapon.rarity } or nil,
		version = launch.versionNumber,
		values = readValues(env, skill),
		stats = readStats(env, skill),
		texts = readTexts(),
		settings = settings,
		off = off,
	}
end

-- Only for the test of the write block.
function methods.testWrite(input)
	io.open(input.path, "w"):close()
	return {}
end

function methods.calculate(input)
	loadBuildFromXML(buildXml(input), "setup")
	return readResult()
end

-- Adds one passive node at a time to the same setup, with the function that PoB uses to compare nodes. The tree of the setup does not change.
function methods.comparePassives(input)
	loadBuildFromXML(buildXml(input), "setup")
	local result = readResult()
	local calculate = build.calcsTab:GetMiscCalculator()
	local skill = build.calcsTab.mainEnv.player.mainSkill
	result.nodes = {}
	for _, id in ipairs(input.nodeIds) do
		local node = build.spec.nodes[id]
		if not node then error("PoB does not know the passive node " .. id .. ".", 0) end
		table.insert(result.nodes, { id = id, name = node.dn, unread = unreadLines(node), values = readValues({ player = { output = calculate({ addNodes = { [node] = true } }) } }, skill) })
	end
	return result
end

-- The group with the skill to calculate. With two groups, the result would not say which one it shows.
local function selectGroup(skillId)
	local selected
	for index, group in ipairs(build.skillsTab.socketGroupList) do
		for position, gem in ipairs(group.gemList) do
			if gem.skillId == skillId then
				if selected then error("PoB reads the skill " .. skillId .. " more than one time. The file must have it one time.", 0) end
				if position > 1 then error("The skill " .. skillId .. " is not the first gem of its group.", 0) end
				selected = group
				build.mainSocketGroup = index
			end
		end
	end
	if not selected then error("PoB reads no skill " .. skillId .. " from the file.", 0) end
	return selected
end

-- The group that PoB calculated.
local function readGroup(selected)
	if build.skillsTab.socketGroupList[build.mainSocketGroup] ~= selected then error("PoB calculates a different group of gems.", 0) end
	return { level = selected.gemList[1].level, supports = names({ unpack(selected.gemList, 2) }, function(gem) return gem.skillId or gem.nameSpec end) }
end

-- Reads a .build file with the import functions of PoB, and selects one skill. PoB reads no items from this format.
function methods.calculateBuildFile(input)
	loadBuildFromXML(buildXml(input), "build file")
	local import = require("Modules.BuildExportPoE2")
	local file = dkjson.decode(input.file)
	local spec = new("PassiveSpec"):PassiveSpec(build, TREE_VERSION)
	local unknownPassives = import.ImportTree(spec, file)
	table.insert(build.treeTab.specList, spec)
	build.treeTab:SetActiveSpec(#build.treeTab.specList)
	local skillSet = build.skillsTab:NewSkillSet(nil, "file")
	local unknownGems = import.ImportSkills(build.skillsTab, skillSet, file)
	build.skillsTab:SetActiveSkillSet(skillSet.id)
	local selected = selectGroup(input.skillId)
	build.buildFlag = true
	runCallback("OnFrame")
	local result = readResult()
	local unread, attributes = {}, {}
	for _, entry in ipairs(file.passives) do
		local id = spec.tree.nodeIdByStringId[entry.id]
		if id and not spec.allocNodes[id] then table.insert(unread, entry.id) end
		-- Only the note of an attribute passive is a choice. With no note, PoB selects an attribute and gives no error.
		if id and spec.allocNodes[id] and spec.tree.nodes[id].isAttribute and spec.nodes[id].dn ~= entry.additional_text then
			table.insert(attributes, entry.id .. ": " .. (entry.additional_text or "no choice") .. " in the file, " .. spec.nodes[id].dn .. " in PoB")
		end
	end
	local groups = {}
	for _, group in ipairs(build.skillsTab.socketGroupList) do
		local gem = group.gemList[1]
		table.insert(groups, { skillId = gem.skillId, level = gem.level, quality = gem.quality, supports = #group.gemList - 1 })
	end
	result.import = {
		selected = readGroup(selected), unknownPassives = unknownPassives, disconnectedPassives = unread, wrongAttributes = attributes, unknownGems = unknownGems,
		items = names(build.itemsTab.items, function(item) return item.name end),
		groups = groups,
		ascendancy = build.spec.curAscendClassName,
	}
	return result
end

-- The parts of an exported PoB file that the adapter knows (docs/phases/04.6-report.md, section 7b). It refuses each other part, because PoB could use it, or lose it with no error.
-- attrib: "any", or the only permitted value. children: the permitted elements. "one": exactly one. A text in an element is only permitted with text = true.
local function shape(attrib, children, text) return { attrib = attrib, children = children or {}, text = text } end
local function any(names, others)
	local attrib = others or {}
	for name in names:gmatch("%S+") do attrib[name] = "any" end
	return attrib
end
local FILE_SHAPE = shape({}, { PathOfBuilding2 = "one" })
local SHAPES = {
	PathOfBuilding2 = shape({}, { Build = "one", Tree = "one", Skills = "one", Items = "one", Config = "one", Calcs = "many", Party = "many", Import = "many" }),
	Build = shape(any("level className ascendClassName mainSocketGroup viewMode", { targetVersion = liveTargetVersion, characterLevelAutoMode = "false" })),
	Tree = shape(any("activeSpec"), { Spec = "one" }),
	Spec = shape(any("title nodes classId classInternalId ascendClassId ascendancyInternalId", { treeVersion = TREE_VERSION, secondaryAscendClassId = "0", masteryEffects = "" }), { URL = "many", Sockets = "many", Overrides = "many" }),
	URL = shape({}, {}, true),
	Sockets = shape({}, { Socket = "many" }),
	Socket = shape(any("nodeId itemId")),
	Overrides = shape({}, { AttributeOverride = "many", VariantOverride = "many" }),
	AttributeOverride = shape(any("strNodes dexNodes intNodes")),
	VariantOverride = shape(any("nodeId effectId")),
	Skills = shape(any("activeSkillSet showLegacyGems defaultGemLevel defaultGemQuality showSupportGemTypes sortGemsByDPS sortGemsByDPSField"), { SkillSet = "one" }),
	SkillSet = shape(any("id title"), { Skill = "many" }),
	Skill = shape(any("adopted enabled includeInFullDPS label slot source mainActiveSkill mainActiveSkillCalcs set1 set2 set3"), { Gem = "many" }),
	Gem = shape(any("gemId variantId skillId nameSpec level quality enabled statSetIndex statSetIndexCalcs", { count = "1", corrupted = "false", corruptLevel = "0", enableGlobal1 = "true", enableGlobal2 = "true" }), { StatSetIndex = "many" }),
	StatSetIndex = shape(any("grantedEffect index")),
	Items = shape(any("activeItemSet showStatDifferences", { weaponSet = "1" }), { Item = "many", ItemSet = "one" }),
	Item = shape(any("id"), { ModRange = "many" }, true),
	ModRange = shape(any("id", { range = "0.5" })),
	ItemSet = shape(any("id title", { weaponSet = "1" }), { Slot = "many", RuneSlot = "many" }),
	Slot = shape(any("name itemId itemPbURL", { active = "false" })),
	RuneSlot = shape(any("slotName", { runeName = "None" })),
	-- calculateXml replaces this part and checks it first.
	Config = "not checked",
	Calcs = shape({}, { Input = "many" }),
	Input = shape(any("name number string boolean")),
	Party = shape(any("ShowAdvanceTools append destination")),
	Import = shape(any("lastCharacterHash importLink")),
}

-- With a fixed order, the same file always gives the same error.
local function sortedKeys(list)
	local keys = {}
	for key in pairs(list) do table.insert(keys, key) end
	table.sort(keys)
	return keys
end

-- The error gives the name of an attribute and not its value, because a value can be private.
local function checkShape(node, own)
	local where = node.elem or "file"
	local count = {}
	for _, name in ipairs(sortedKeys(node.attrib or {})) do
		local value, permitted = node.attrib[name], own.attrib[name]
		if not permitted then error("The adapter does not know the part " .. where .. " " .. name .. " of the file.", 0) end
		if permitted ~= "any" and value ~= permitted then error("The adapter supports only " .. name .. '="' .. permitted .. '" in the part ' .. where .. " of the file.", 0) end
	end
	for _, part in ipairs(node) do
		if type(part) == "string" then
			if not own.text and part:find("%S") then error("The adapter does not know the text in the part " .. where .. " of the file.", 0) end
		else
			if not own.children[part.elem] then error("The adapter does not know the part " .. part.elem .. " in " .. where .. " of the file.", 0) end
			count[part.elem] = (count[part.elem] or 0) + 1
			if SHAPES[part.elem] ~= "not checked" then checkShape(part, SHAPES[part.elem]) end
		end
	end
	for _, name in ipairs(sortedKeys(own.children)) do
		if own.children[name] == "one" and count[name] ~= 1 then error("The file must have exactly one part " .. name .. ". It has " .. (count[name] or 0) .. ".", 0) end
	end
end

-- Finds an element by its path. checkShape proved that there is only one.
local function child(node, ...)
	for _, name in ipairs({ ... }) do
		local parent = node
		for _, part in ipairs(parent) do
			if type(part) == "table" and part.elem == name then node = part end
		end
	end
	return node
end

-- PoB reads the gem ID first, and the skill ID only without a gem ID (src/Classes/SkillsTab.lua, LoadSkill). nil: PoB does not know the gem.
local function skillOfGem(gem)
	if not gem.attrib.gemId then return data.skills[gem.attrib.skillId] end
	local variants = data.gemsByGameId[gem.attrib.gemId]
	if not variants then return nil end
	local record = variants[gem.attrib.variantId]
	if not record then
		local _
		_, record = next(variants)
		if next(variants, _) then error("The gem " .. gem.attrib.gemId .. " has more than one variant in PoB, and the file selects none.", 0) end
	end
	return data.skills[record.grantedEffectId]
end

-- Each skill of the file. PoB can remove a group, so its own list is not sufficient. Also the group with the selected skill.
local function readFileSkills(skillSet, selectedId)
	local skills, selected = {}, nil
	for _, group in ipairs(skillSet) do
		for _, gem in ipairs(group) do
			local skill = skillOfGem(gem)
			local enabled = group.attrib.enabled == "true" and gem.attrib.enabled ~= "false"
			if not (gem.attrib.gemId or gem.attrib.skillId) then error("A gem in the file has no ID.", 0) end
			if not (skill and skill.support) then
				table.insert(skills, { skillId = skill and skill.id or gem.attrib.skillId or gem.attrib.gemId, known = skill ~= nil, enabled = enabled })
			end
			if skill and skill.id == selectedId then
				if selected then error("The file has the skill " .. selectedId .. " more than one time.", 0) end
				selected = group
				if (tonumber(gem.attrib.statSetIndex) or 1) ~= 1 or #gem > 0 then error("The file selects a different part of the skill " .. selectedId .. ".", 0) end
			end
		end
	end
	if not selected then error("PoB reads no skill " .. selectedId .. " from the file.", 0) end
	if selected.attrib.enabled ~= "true" then error("The group of the skill " .. selectedId .. " is off in the file.", 0) end
	if selected.attrib.set1 == "false" then error("The skill " .. selectedId .. " is not in weapon set 1.", 0) end
	for _, gem in ipairs(selected) do
		if gem.attrib.enabled == "false" then error("The gem " .. (gem.attrib.nameSpec or "with no name") .. " in the group of the skill " .. selectedId .. " is off in the file.", 0) end
	end
	return skills, selected
end

-- PoB must use each gem of the selected group with the level and the quality of the file.
local function compareGroup(ofFile, group)
	if #ofFile ~= #group.gemList then error("The file has " .. #ofFile .. " gems in the group, and PoB has " .. #group.gemList .. ".", 0) end
	for index, gem in ipairs(ofFile) do
		for _, name in ipairs({ "level", "quality" }) do
			if tonumber(gem.attrib[name]) ~= group.gemList[index][name] then
				error("The gem " .. (gem.attrib.nameSpec or "with no name") .. " has " .. name .. " " .. tostring(gem.attrib[name]) .. " in the file, and PoB uses " .. tostring(group.gemList[index][name]) .. ".", 0)
			end
		end
	end
end

-- The choice of each attribute passive, and the effect of each passive with more than one effect.
local function readChoices(tree)
	local attributes, variants = {}, {}
	for _, overrides in ipairs(tree) do
		for _, entry in ipairs(overrides.elem == "Overrides" and overrides or {}) do
			if entry.elem == "VariantOverride" then variants[tonumber(entry.attrib.nodeId)] = tonumber(entry.attrib.effectId) end
			for _, choice in ipairs({ { "strNodes", "Strength" }, { "dexNodes", "Dexterity" }, { "intNodes", "Intelligence" } }) do
				for id in (entry.attrib[choice[1]] or ""):gmatch("%d+") do attributes[tonumber(id)] = choice[2] end
			end
		end
	end
	return attributes, variants
end

-- The header lines and the tags of an item text that the adapter knows ("Bonded" is a modifier of a rune). Other ones can select a variant or change a value.
local ITEM_LINES, ITEM_TAGS = {}, {}
for name in ("Rarity,Unique ID,Base ID,UniqueID,Item Level,LevelReq,Limited to,Implicits,Quality,Suffix,Prefix,Rare Name Word IDs,Sockets,Rune,Armour,Evasion,Energy Shield,Charm Slots,Bonded"):gmatch("[^,]+") do ITEM_LINES[name] = true end
for name in ("tags range mod fractured rune augment stats crafted enchant desecrated"):gmatch("%S+") do ITEM_TAGS[name] = true end

local function compareItems(ofFile)
	local ids = {}
	for _, node in ipairs(ofFile) do
		if node.elem == "Item" then
			if ids[node.attrib.id] then error("Two items in the file have the same number.", 0) end
			ids[node.attrib.id] = true
			local item = build.itemsTab.items[tonumber(node.attrib.id)]
			local name = item and item.name or "that PoB does not read"
			for _, text in ipairs(node) do
				for line in (type(text) == "string" and text or ""):gmatch("[^\r\n]+") do
					line = line:match("^%s*(.-)%s*$")
					while line:sub(1, 1) == "{" do
						local tag, rest = line:match("^(%b{})(.*)$")
						local tagName = tag and tag:match("^{([%a]+)[:}]")
						if not ITEM_TAGS[tagName] then error("The adapter does not know the tag " .. (tagName or "with no name") .. " of the item " .. name .. ".", 0) end
						line = rest
					end
					local header, value = line:match("^([%a %(%)]+): (.+)$")
					if header and not ITEM_LINES[header] then error("The adapter does not know the line " .. header .. " of the item " .. name .. ".", 0) end
					if item and header == "Quality" and tonumber(value) ~= (item.quality or 0) then error("The item " .. name .. " has quality " .. value .. " in the file, and PoB uses " .. tostring(item.quality) .. ".", 0) end
					if item and header == "Base ID" and value ~= item.base.id then error("The item " .. name .. " has a different base in PoB.", 0) end
				end
			end
		end
	end
end

-- Loads an exported PoB file. The text stays the same, but our settings replace the settings block, and a slot can get a different name.
function methods.calculateXml(input)
	local text = input.file
	local from, to = text:find("<Config%s.-</Config>")
	if not from then error("The file has no settings block.", 0) end
	local config = text:sub(from, to)
	if config:find("<Input%s") or config:find("<CustomModifierBlock[^>]*[^/>]>") then
		error("The file has its own PoB settings. The adapter does not read them.", 0)
	end
	local ourConfig, problem = common.xml.ComposeXML(configElement(input))
	if not ourConfig then error(problem, 0) end
	text = text:sub(1, from - 1) .. ourConfig:gsub("^%s*<%?.-%?>", "") .. text:sub(to + 1)
	for _, slot in ipairs(input.renameSlots or {}) do
		local start, stop = text:find('<Slot name="' .. slot.from .. '"', 1, true)
		if not start then error("The file has no slot " .. slot.from .. ".", 0) end
		text = text:sub(1, start - 1) .. '<Slot name="' .. slot.to .. '"' .. text:sub(stop + 1)
	end
	local file, broken = common.xml.ParseXML(text)
	if not file then error("The file is not correct XML: " .. tostring(broken) .. ".", 0) end
	checkShape(file, FILE_SHAPE)
	file = file[1]
	local tree, itemsOfFile = child(file, "Tree", "Spec"), child(file, "Items")
	if not tree.attrib.nodes then error("The file has no list of passives.", 0) end
	local fileSkills, selectedOfFile = readFileSkills(child(file, "Skills", "SkillSet"), input.skillId)
	loadBuildFromXML(text, "exported file")
	for _, class in ipairs({ { "className", build.spec.curClassName }, { "ascendClassName", build.spec.curAscendClassName } }) do
		local name, value = class[1], class[2]
		local ofFile = child(file, "Build").attrib[name]
		if ofFile ~= value then error("The file has " .. name .. " " .. tostring(ofFile) .. ", and PoB uses " .. tostring(value) .. ".", 0) end
	end
	local selected = selectGroup(input.skillId)
	compareGroup(selectedOfFile, selected)
	for _, gem in ipairs(selected.gemList) do
		if gem.skillId == input.without then gem.enabled = false end
	end
	build.skillsTab:ProcessSocketGroup(selected)
	-- PoB counts the quest rewards of the tree. A run can switch them off, to show their effect.
	local questRewards, removed = {}, {}
	for id, node in pairs(build.spec.allocNodes) do
		if node.isQuestReward then
			table.insert(questRewards, { name = node.dn, lines = node.sd or {} })
			if input.withoutQuestRewards then
				node.alloc = false
				build.spec.allocNodes[id] = nil
				removed[id] = true
			end
		end
	end
	table.sort(questRewards, function(a, b) return a.name < b.name end)
	build.buildFlag = true
	runCallback("OnFrame")
	local result = readResult()
	-- Each item of the file, and what PoB does with it. "used" is an item of the calculation. PoB can have an item in a slot and not use it.
	local items, placed, slots, used = {}, {}, build.itemsTab.slots, {}
	for _, item in pairs(build.calcsTab.mainEnv.player.itemList) do used[item.id or 0] = true end
	local function place(slot, equipped, id)
		id = tonumber(id) or 0
		if id == 0 then return end
		local item = build.itemsTab.items[id]
		placed[id] = true
		table.insert(items, { slot = slot, item = item and item.name or "an item that PoB does not read", state = not item and "lost" or used[id] and "used" or equipped == id and "not active" or "lost" })
	end
	local function visit(node, work)
		if type(node) ~= "table" then return end
		work(node)
		for _, child in ipairs(node) do visit(child, work) end
	end
	-- PoB gives no error for a passive that it does not know or does not allocate, and none for a choice that it does not use.
	local spec, unknownPassives, disconnectedPassives, wrongAttributes = build.spec, {}, {}, {}
	local attributes, variants = readChoices(tree)
	for id in tree.attrib.nodes:gmatch("%d+") do
		id = tonumber(id)
		local node, ofTree = spec.nodes[id], spec.tree.nodes[id]
		local name = node and (node.dn or "no name") .. " (" .. id .. ")"
		if not node then
			table.insert(unknownPassives, tostring(id))
		elseif not spec.allocNodes[id] and not removed[id] then
			table.insert(disconnectedPassives, name)
		elseif ofTree and ofTree.isAttribute and node.dn ~= attributes[id] then
			table.insert(wrongAttributes, name .. ": " .. (attributes[id] or "no choice") .. " in the file, " .. node.dn .. " in PoB")
		elseif ofTree and (ofTree.isMultipleChoiceVariant or variants[id]) then
			local used = spec.hashOverrides[id] and spec.hashOverrides[id].variantEffectId
			if not variants[id] or used ~= variants[id] and not spec.allocNodes[variants[id]] then
				table.insert(wrongAttributes, name .. ": choice " .. (variants[id] or "none") .. " in the file, " .. (used or "none") .. " in PoB")
			end
		end
	end
	-- An item can allocate a passive by its name. PoB gives no error for a name that it does not know.
	for _, passive in ipairs(build.calcsTab.mainEnv.modDB:List(nil, "GrantedPassive")) do
		local name = type(passive) == "string" and passive .. " (from an item)" or "a passive from an item"
		if #spec:ResolveGrantedPassiveNodes(passive) == 0 and unknownPassives[#unknownPassives] ~= name then table.insert(unknownPassives, name) end
	end
	compareItems(itemsOfFile)
	visit(file, function(node)
		if node.elem == "Slot" then place(node.attrib.name, slots[node.attrib.name] and slots[node.attrib.name].selItemId, node.attrib.itemId) end
		if node.elem == "Socket" then place("Jewel " .. node.attrib.nodeId, build.spec.jewels[tonumber(node.attrib.nodeId)], node.attrib.itemId) end
	end)
	visit(file, function(node)
		if node.elem == "Item" and not placed[tonumber(node.attrib.id)] then place("no slot", nil, node.attrib.id) end
	end)
	local groups = {}
	for _, group in ipairs(build.skillsTab.socketGroupList) do
		local gem = group.gemList[1]
		if gem then table.insert(groups, { skillId = gem.skillId or gem.nameSpec, level = gem.level, quality = gem.quality, supports = #group.gemList - 1 }) end
	end
	result.import = {
		selected = readGroup(selected), items = items, groups = groups, skills = fileSkills, questRewards = questRewards, ascendancy = build.spec.curAscendClassName,
		unknownPassives = unknownPassives, disconnectedPassives = disconnectedPassives, wrongAttributes = wrongAttributes,
	}
	return result
end

return function(method, input)
	return check(xpcall(function()
		local run = methods[method] or error("engine.lua has no method " .. method .. ".", 0)
		return dkjson.encode(run(dkjson.decode(input)))
	end, debug.traceback))
end
