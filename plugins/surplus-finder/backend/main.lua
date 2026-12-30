local http = require("http")
local logger = require("logger")
local millennium = require("millennium")

-- Must match frontend/steam.ts and millennium.toml.
local VERSION = "0.3.0"

-- Steam's public inventory address: Steam community items (app 753, context 6). Read only, and sent
-- without any sign-in, so it answers only if the inventory is public.
local ADDRESS = "https://steamcommunity.com/inventory/%s/753/6?l=%s&count=%d%s"
local PAGE_SIZE = 1000

---@ffi
--- The version of this backend. Steam can load a newer page while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

---@ffi
--- One page of a public inventory: the HTTP status, a line break, then the reply as Steam sent it.
--- The status is 0 if Steam could not be reached. The page checks the reply; nothing is decoded here.
---@param steam_id string
---@param language string
---@param after string
---@return string
function get_public_page(steam_id, language, after)
    if type(steam_id) ~= "string" or not steam_id:match("^7656119%d%d%d%d%d%d%d%d%d%d$") then return "400\n" end
    if type(language) ~= "string" or not language:match("^%l+$") then language = "english" end
    local start = type(after) == "string" and after:match("^%d+$") and "&start_assetid=" .. after or ""
    local reply = http.get(string.format(ADDRESS, steam_id, language, PAGE_SIZE, start), { timeout = 30, follow_redirects = false })
    if not reply then
        logger:warn("Steam's inventory page could not be reached")
        return "0\n"
    end
    return tostring(reply.status) .. "\n" .. tostring(reply.body or "")
end

return {
    on_load = function()
        logger:info("Surplus Finder loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
