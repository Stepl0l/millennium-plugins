local history = require("history")
local json = require("json")
local logger = require("logger")
local millennium = require("millennium")

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.1.0"

local CODES = { invalid = true, unreadable = true }

local function answer(what, work, ...)
    local ok, result = pcall(work, ...)
    if ok then return result end
    logger:warn(what .. " failed: " .. tostring(result))
    return CODES[result] and result or "failed"
end

---@ffi
--- The version of this backend. Steam can load a newer menu while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- Everything recorded for an account: { code, folder, history, state, state_code, playing }
---@param account string
---@return string
function load_history(account)
    local result = answer("Loading history", history.load, account)
    return json.encode(type(result) == "table" and result or { code = result })
end

---@ffi
--- Adds lines to one year's history file. Returns "ok" once they are confirmed on disk.
---@param account string
---@param year number
---@param lines string
---@return string
function append_history(account, year, lines)
    return json.encode({ code = answer("Saving history", history.append, account, year, lines) })
end

---@ffi
--- Saves Steam's last known totals and the open sessions.
---@param account string
---@param text string
---@return string
function save_state(account, text)
    return json.encode({ code = answer("Saving state", history.save_state, account, text) })
end

---@ffi
--- Saves how long the running games have been played so far.
---@param account string
---@param text string
---@return string
function save_playing(account, text)
    return json.encode({ code = answer("Saving the current session", history.save_playing, account, text) })
end

---@ffi
--- Writes a spreadsheet file to the history folder: { code, name }
---@param text string
---@return string
function export_csv(text)
    local name = answer("Export", history.export, text)
    local ok = name:match("%.csv$") ~= nil
    return json.encode({ code = ok and "ok" or name, name = ok and name or nil })
end

---@ffi
--- Moves an account's recorded history to the Recycle Bin. "ok" means it is confirmed there.
---@param account string
---@return string
function delete_history(account)
    local code = answer("Delete", history.delete, account)
    logger:info("Delete history: " .. code)
    return json.encode({ code = code })
end

return {
    on_load = function()
        logger:info("Playtime History loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
