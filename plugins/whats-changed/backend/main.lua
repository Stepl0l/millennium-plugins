local http = require("http")
local logger = require("logger")
local millennium = require("millennium")

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.1.0"
local NEWS = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?feeds=steam_community_announcements&count=100&appid="
local TIMEOUT_SECONDS = 10
local MAX_BYTES = 8 * 1024 * 1024

local function failure(appid, reason)
    logger:warn("News for " .. tostring(appid) .. " failed: " .. tostring(reason))
    return '{"status":"error"}'
end

---@ffi
--- The version of this backend. Steam can load a newer frontend while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- A game's newest developer posts, exactly as Steam's public news service sends them.
--- Otherwise {"status":"none"} for a game without news, or {"status":"error"}. Sends only the app ID.
--- The text is not decoded here: Millennium's own JSON reader crashes on damaged text.
---@param appid number
---@return string
function get_news(appid)
    if type(appid) ~= "number" or appid < 1 or appid >= 2 ^ 31 or appid ~= math.floor(appid) then
        return failure(appid, "invalid game id")
    end
    local called, res, err = pcall(http.get, NEWS .. string.format("%d", appid), { timeout = TIMEOUT_SECONDS })
    if not called then return failure(appid, res) end
    if not res then return failure(appid, err) end
    -- Steam answers 403 with an empty object for games that have no news at all.
    if res.status == 403 and type(res.body) == "string" and res.body:match("^%s*{%s*}%s*$") then
        return '{"status":"none"}'
    end
    if res.status ~= 200 then return failure(appid, "status " .. tostring(res.status)) end
    if type(res.body) ~= "string" or res.body == "" or #res.body > MAX_BYTES then
        return failure(appid, "unusable reply")
    end
    return res.body
end

return {
    on_load = function()
        logger:info("What Changed loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
