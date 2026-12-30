-- Reads save and config locations from PCGamingWiki. Sends only the game's name.
local http = require("http")
local safe_json = require("safe_json")
local utils = require("utils")

local M = {}
local API = "https://www.pcgamingwiki.com/w/api.php?format=json&"
local MAX_PAGES = 4
local cache = {}

local function request(query)
    local called, res, err = pcall(http.get, API .. query)
    if not called then return nil, tostring(res) end
    if not res then return nil, tostring(err) end
    if res.status ~= 200 then return nil, "status " .. tostring(res.status) end
    local data = safe_json.decode(res.body)
    if not data then return nil, "unreadable reply" end
    return data
end

local function clean_name(name)
    for _, mark in ipairs({ "®", "™", "©" }) do name = name:gsub(mark, "") end
    return (name:gsub("%s+", " "):gsub("^ ", ""):gsub(" $", ""))
end

local function lists_appid(text, appid)
    local wanted = tostring(appid)
    for line in text:gmatch("[^\n]+") do
        local ids = line:lower():match("^%s*|%s*steam appid[^=]*=(.*)")
        if ids then
            for id in ids:gmatch("%d+") do
                if id == wanted then return true end
            end
        end
    end
    return false
end

-- Splits on "|" only outside nested {{templates}}.
local function split(text)
    local parts, depth, start, i = {}, 0, 1, 1
    while i <= #text do
        local two = text:sub(i, i + 1)
        if two == "{{" then depth = depth + 1; i = i + 2
        elseif two == "}}" then depth = depth - 1; i = i + 2
        else
            if depth == 0 and text:sub(i, i) == "|" then
                parts[#parts + 1] = text:sub(start, i - 1)
                start = i + 1
            end
            i = i + 1
        end
    end
    parts[#parts + 1] = text:sub(start)
    return parts
end

function M.parse(text)
    text = text:gsub("<!%-%-.-%-%->", ""):gsub("<ref[^>]*/>", ""):gsub("<ref.->.-</ref>", "")
    local found = { config = {}, saves = {} }
    -- Start at each entry: they sit inside an outer {{Game data|...}} block.
    for start in text:gmatch("(){{%s*[Gg]ame data/") do
        local block = text:match("^%b{}", start) or ""
        local kind, body = block:match("^{{%s*[Gg]ame data/(%a+)%s*|(.*)}}$")
        local into = kind and found[kind:lower()]
        if into then
            local parts = split(body)
            local system = parts[1]:lower():match("^%s*(.-)%s*$")
            if system == "windows" or system == "steam" then
                for i = 2, #parts do
                    local path = parts[i]:match("^%s*(.-)%s*$")
                    if path ~= "" then into[#into + 1] = path end
                end
            end
        end
    end
    return found
end

-- Returns { config, saves }, false when no page matches, or nil and an error.
function M.locations(appid, name)
    if cache[appid] ~= nil then return cache[appid] end
    name = clean_name(name)
    local result, err = request("action=query&list=search&srnamespace=0&srlimit=5&srsearch=" .. utils.url_encode(name))
    if not result then return nil, err end
    if not (result.query and result.query.search) then return nil, "search failed" end

    local titles = {}
    for _, hit in ipairs(result.query.search) do
        if hit.title:lower() == name:lower() then
            table.insert(titles, 1, hit.title)
        else
            titles[#titles + 1] = hit.title
        end
    end
    for i = 1, math.min(#titles, MAX_PAGES) do
        local page, page_err = request("action=parse&prop=wikitext&redirects=1&page=" .. utils.url_encode(titles[i]))
        if not page then return nil, page_err end
        local text = page.parse and page.parse.wikitext and page.parse.wikitext["*"]
        if text and lists_appid(text, appid) then
            cache[appid] = M.parse(text)
            return cache[appid]
        end
    end
    cache[appid] = false
    return false
end

return M
