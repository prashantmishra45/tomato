if redis.call('XLEN',KEYS[1]) >= 4096 then
    return redis.error_reply('Dispatch stream at capacity')
end
return redis.call('XADD',KEYS[1],'*','event_id',ARGV[1],'order_id',ARGV[2],'event_type','ORDER_READY')
