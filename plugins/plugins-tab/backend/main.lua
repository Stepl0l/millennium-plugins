-- Everything this plugin shows is already in Steam, so there is nothing to do here.
local millennium = require("millennium")

return {
    on_load = function() millennium.ready() end,
    on_unload = function() end,
    on_frontend_loaded = function() end,
}
