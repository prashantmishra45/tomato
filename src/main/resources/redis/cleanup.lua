-- Selection and removal run without any other client interleaving a ping.
local time = redis.call('TIME')
local cutoff = time[1] * 1000 + math.floor(time[2] / 1000) - tonumber(ARGV[1])
local ids = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', cutoff, 'LIMIT', 0, ARGV[2])
if #ids == 0 then return 0 end
-- The range selection is also the final freshness check in this atomic script.
redis.call('ZREM', KEYS[1], unpack(ids))
return redis.call('ZREM', KEYS[2], unpack(ids))
