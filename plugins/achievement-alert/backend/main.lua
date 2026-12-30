local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local storage = require("storage")

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.1.1"

---@ffi
--- The version of this backend, so the page can notice an unfinished update.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- An account's record, as JSON: { code, record, folder }
---@param account string
---@return string
function load_record(account)
    local ok, code, text = pcall(storage.load, account)
    if not ok then
        logger:warn("Could not read the record: " .. tostring(code))
        return json.encode({ code = code == "unreadable" and code or "failed" })
    end
    -- The text was checked by storage, so it goes in as it is.
    return '{"code":"' .. code .. '","folder":' .. json.encode(storage.root()) .. (text and ',"record":' .. text or "") .. "}"
end

---@ffi
--- Saves an account's record. Returns JSON: { code }
---@param account string
---@param text string
---@return string
function save_record(account, text)
    local ok, problem = pcall(storage.save, account, text)
    if ok then return '{"code":"ok"}' end
    logger:warn("Could not save the record: " .. tostring(problem))
    return json.encode({ code = problem == "unreadable" and problem or "failed" })
end

return {
    on_load = function()
        logger:info("Achievement Alert loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
