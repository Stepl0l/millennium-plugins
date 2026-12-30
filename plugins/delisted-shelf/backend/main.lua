local http = require("http")
local logger = require("logger")
local millennium = require("millennium")

-- Must match frontend/version.ts and millennium.toml.
local VERSION = "0.1.0"
local URL = "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json="
local MAX_IDS = 100

---@ffi
--- The version of this backend. Steam can load a newer page while an older backend is still running.
---@return string
function get_version()
    return VERSION
end

local function failure(reason)
    logger:warn("Store check failed: " .. reason)
    return '{"error":"' .. reason .. '"}'
end

---@ffi
--- Asks Steam's public store service about up to 100 apps. Only the ids and the country are sent; nothing identifies the user.
--- Returns Steam's JSON reply, or { error } with "invalid", "offline", "busy" or "status N".
---@param ids string App ids separated by commas
---@param country string Two capital letters
---@return string
function get_store_items(ids, country)
    if type(ids) ~= "string" or type(country) ~= "string" or not country:match("^%u%u$") or not ids:match("^[%d,]+$") then
        return failure("invalid")
    end
    local list = {}
    for id in ids:gmatch("%d+") do
        if #id > 10 then return failure("invalid") end
        list[#list + 1] = '{"appid":' .. id .. "}"
    end
    if #list == 0 or #list > MAX_IDS then return failure("invalid") end
    local query = '{"ids":[' .. table.concat(list, ",") .. '],"context":{"language":"english","country_code":"' .. country
        .. '","steam_realm":1},"data_request":{"include_release":true,"include_all_purchase_options":true}}'
    query = query:gsub("[^%w]", function(char) return ("%%%02X"):format(char:byte()) end)

    local called, reply = pcall(http.get, URL .. query, { timeout = 30 })
    if not called or not reply then return failure("offline") end
    if reply.status == 429 or reply.status == 503 then return failure("busy") end
    if reply.status ~= 200 then return failure("status " .. tostring(tonumber(reply.status) or 0)) end
    return reply.body
end

return {
    on_load = function()
        logger:info("Delisted Shelf loaded")
        millennium.ready()
    end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
