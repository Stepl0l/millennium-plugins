local backup = require("backup")
local fs = require("fs")
local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local paths = require("paths")
local pcgw = require("pcgw")
local profiles = require("profiles")
local screenshots = require("screenshots")
local steam = require("steam")
local volume = require("volume")

local function valid_appid(appid)
    return type(appid) == "number" and appid >= 1 and appid < 2 ^ 31 and appid == math.floor(appid)
end

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.8.0"

---@ffi
--- The version of this backend. Steam can load a newer menu while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- The game's install folder, or an empty string if it is not installed.
---@param appid number
---@return string
function get_install_folder(appid)
    return valid_appid(appid) and (steam.install_dir(appid)) or ""
end

---@ffi
--- The engine a game was made with: unity, unreal, source, source2, or an empty string if unknown.
---@param appid number
---@return string
function get_engine(appid)
    local folder = valid_appid(appid) and steam.install_dir(appid)
    local ok, engine = pcall(steam.engine, folder or "")
    return folder and ok and engine or ""
end

---@ffi
--- Sets a running game's level in Windows' volume mixer, once for each sound unless `again`. Returns JSON: { code, changed }
---@param appid number
---@param percent number
---@param again boolean
---@return string
function set_game_volume(appid, percent, again)
    local folder = valid_appid(appid) and steam.install_dir(appid)
    if not folder or type(percent) ~= "number" or not (percent >= 0 and percent <= 100) then return '{"code":"failed"}' end
    local ok, result = pcall(volume.set, folder, percent / 100, again == true)
    if ok then return json.encode({ code = "ok", changed = result }) end
    return json.encode({ code = "failed", detail = tostring(result) })
end

---@ffi
--- A running game's levels in Windows' volume mixer, as JSON: { code, sounds = { { name, percent } } }
---@param appid number
---@return string
function get_game_volume(appid)
    local folder = valid_appid(appid) and steam.install_dir(appid)
    if not folder then return '{"code":"failed"}' end
    local ok, list = pcall(volume.levels, folder)
    if not ok then return json.encode({ code = "failed", detail = tostring(list) }) end
    local sounds = {}
    for i, sound in ipairs(list) do
        sounds[i] = { name = sound.name, percent = math.floor(sound.level * 100 + 0.5) }
    end
    return json.encode({ code = "ok", sounds = #sounds > 0 and sounds or nil })
end

local function failure(reason)
    logger:warn("Save and config lookup failed: " .. reason)
    return json.encode({ status = "error", reason = reason })
end

---@ffi
--- Existing save and config folders, as JSON: { status, reason, saves, configs }
---@param appid number
---@param name string
---@param account string
---@return string
function get_data_folders(appid, name, account)
    if not valid_appid(appid) then return failure("invalid game id") end
    local install, installed_name = steam.install_dir(appid)
    if type(name) ~= "string" or name == "" then name = installed_name end
    if not name or name == "" or #name > 200 then return failure("game name unavailable") end
    local found, err = pcgw.locations(appid, name)
    if found == nil then return failure("PCGamingWiki: " .. tostring(err)) end
    if found == false then return '{"status":"unlisted"}' end

    local ctx = {
        install = install,
        steam = millennium.steam_path(),
        account = type(account) == "string" and account:match("^%d+$") or nil,
    }
    local reply = { status = "ok" }
    -- Empty lists are left out: Lua cannot tell an empty list from an empty object.
    local saves = paths.existing_folders(found.saves, ctx)
    local configs = paths.existing_folders(found.config, ctx)
    if #saves > 0 then reply.saves = saves end
    if #configs > 0 then reply.configs = configs end
    return json.encode(reply)
end

local function context(appid, account)
    return {
        install = steam.install_dir(appid),
        steam = millennium.steam_path(),
        account = type(account) == "string" and account:match("^%d+$") or nil,
    }
end

-- Runs a backup action and turns its outcome into JSON: { code }
local function outcome(action, appid, work)
    if not valid_appid(appid) then return '{"code":"failed"}' end
    local ok, code = pcall(work)
    code = tostring(code)
    logger:info(string.format("%s for %d: %s", action, appid, code))
    if not ok and not code:match("^[%a%-]+$") then return json.encode({ code = "failed", detail = code }) end
    return json.encode({ code = code })
end

-- The folders to back up: the user's choice, else PCGamingWiki's, else those in the last backup.
-- Returns the folders, which of them to restore by hand, and whether any save folder was refused.
local function folders_for(appid, name, ctx)
    local chosen = backup.chosen_folder(appid)
    local found = pcgw.locations(appid, name)
    if chosen or found then
        local saves, refused = backup.usable(chosen and { chosen } or paths.existing_folders(found.saves, ctx), ctx)
        local configs = found and paths.existing_folders(found.config, ctx) or {}
        local folders, by_hand = backup.add_configs(saves, configs, ctx)
        return folders, by_hand, refused
    end
    local last = backup.list(appid, name)[1]
    local known, by_hand = {}, {}
    for i, folder in ipairs(last and last.folders or {}) do
        known[i] = folder.path
        by_hand[folder.path] = folder.by_hand
    end
    if found == nil and #known == 0 then error("lookup", 0) end
    local folders, refused = backup.usable(known, ctx)
    return folders, by_hand, refused
end

---@ffi
--- Backs up a game's saves and settings. Reason: "before", "after" or "manual". Returns JSON: { code }
---@param appid number
---@param name string
---@param account string
---@param reason string
---@return string
function backup_saves(appid, name, account, reason)
    return outcome("Backup", appid, function()
        if type(name) ~= "string" or name == "" or #name > 200 or reason == "restore" then error("failed", 0) end
        local folders, by_hand, refused = folders_for(appid, name, context(appid, account))
        if #folders == 0 then return refused and "too-broad" or "no-saves" end
        return backup.save(appid, name, folders, reason, by_hand)
    end)
end

---@ffi
--- A game's backups, newest first, as JSON: { folder, backups }
---@param appid number
---@param name string
---@return string
function list_backups(appid, name)
    if not valid_appid(appid) then return "{}" end
    local ok, backups, folder = pcall(backup.list, appid, tostring(name))
    if not ok then return "{}" end
    local reply = {}
    if #backups > 0 then
        reply.folder, reply.backups = folder, {}
        for i, item in ipairs(backups) do
            reply.backups[i] = { id = item.id, reason = item.reason, created = item.created, files = item.files, bytes = item.bytes }
        end
    end
    return json.encode(reply)
end

---@ffi
--- Restores a backup after backing up the current saves. Returns JSON: { code }
---@param appid number
---@param name string
---@param id string
---@return string
function restore_backup(appid, name, id)
    return outcome("Restore", appid, function()
        return backup.restore(appid, tostring(name), id, context(appid))
    end)
end

---@ffi
--- Games that can be backed up, and where backups go, as JSON: { folder, games }
---@return string
function list_games()
    local names = backup.known_games()
    for id, name in pairs(steam.installed()) do names[id] = name end
    local reply = { folder = backup.root(), started = fs.is_directory(backup.root()) }
    for id, name in pairs(names) do
        reply.games = reply.games or {}
        reply.games[#reply.games + 1] = { appid = id, name = name }
    end
    return json.encode(reply)
end

---@ffi
--- Remembers which folder holds a game's saves. Returns JSON: { code }
---@param appid number
---@param path string
---@return string
function choose_save_folder(appid, path)
    return outcome("Choose folder", appid, function()
        return backup.choose_folder(appid, tostring(path), context(appid))
    end)
end

---@ffi
--- A game's launch option profiles, as JSON: { code, profiles }
---@param appid number
---@return string
function get_launch_profiles(appid)
    if not valid_appid(appid) then return '{"code":"failed"}' end
    local ok, list = pcall(profiles.get, appid)
    if not ok then return json.encode({ code = list == "unreadable" and list or "failed" }) end
    return json.encode({ code = "ok", profiles = #list > 0 and list or nil })
end

---@ffi
--- Replaces a game's profiles with a JSON list of { name, options }. Returns JSON: { code }
---@param appid number
---@param list string
---@return string
function set_launch_profiles(appid, list)
    return outcome("Save launch profiles", appid, function()
        return profiles.set(appid, list)
    end)
end

---@ffi
--- Games with screenshots, and where copies go, as JSON: { folder, started, games }
---@param account string
---@return string
function list_screenshot_games(account)
    local folder = screenshots.root()
    local ok, ids = pcall(screenshots.games, account)
    if not ok then ids = {} end
    return json.encode({ folder = folder, started = fs.is_directory(folder), games = #ids > 0 and ids or nil })
end

---@ffi
--- Copies a game's screenshots to the Pictures folder. Returns JSON: { code, copied }
---@param account string
---@param id string
---@param name string
---@param only_recent boolean
---@return string
function copy_screenshots(account, id, name, only_recent)
    local ok, result = pcall(screenshots.copy, account, id, name, only_recent)
    if ok then return json.encode({ code = "ok", copied = result }) end
    logger:warn("Screenshot copy failed: " .. tostring(result))
    return json.encode({ code = result == "no-space" and result or "failed", detail = tostring(result), copied = 0 })
end

---@ffi
--- Whether a screenshot's copy in Pictures is identical to Steam's file, so that Steam's can go.
---@param account string
---@param id string
---@param name string
---@param file string
---@return boolean
function screenshot_is_copied(account, id, name, file)
    local ok, same = pcall(screenshots.is_copied, account, id, name, file)
    return ok and same == true
end

return {
    on_load = function()
        logger:info("Game Toolkit loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
