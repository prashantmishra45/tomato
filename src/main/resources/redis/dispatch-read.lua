local group = 'tomato-dispatch-workers'
local init = redis.pcall('XGROUP','CREATE',KEYS[1],group,'0','MKSTREAM')
if init.err and not string.find(init.err,'BUSYGROUP',1,true) then return init end
local claimed = redis.call('XAUTOCLAIM',KEYS[1],group,ARGV[1],ARGV[2],ARGV[3],'COUNT',ARGV[4])
local result = {claimed[1]}
for _, message in ipairs(claimed[2]) do table.insert(result,message) end
if #result == 1 then
    local fresh = redis.call('XREADGROUP','GROUP',group,ARGV[1],'COUNT',ARGV[4],'STREAMS',KEYS[1],'>')
    if fresh then
        for _, message in ipairs(fresh[1][2]) do table.insert(result,message) end
    end
end
return result
