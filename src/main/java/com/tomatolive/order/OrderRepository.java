package com.tomatolive.order;

import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import java.math.BigDecimal;
import java.util.Optional;
import java.util.UUID;

public interface OrderRepository extends Repository<Order, UUID> {
    Optional<Order> findById(UUID id);

    @Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select o from DeliveryOrder o where o.id = :id")
    Optional<Order> lockById(UUID id);

    Optional<Order> findByCustomerIdAndIdempotencyKey(UUID customer, String key);

    @Modifying
    @Query(value = """
            INSERT INTO orders (id, customer_id, restaurant_id, pickup_lat, pickup_lng, delivery_lat,
                                delivery_lng, total, status, payment_status, idempotency_key, fingerprint)
            SELECT :id, :customer, r.id, r.lat, r.lng, :lat, :lng, :total, 'PLACED', 'PENDING', :key, :fingerprint
            FROM restaurants r WHERE r.id = :restaurant
            ON CONFLICT (customer_id, idempotency_key) DO NOTHING
            """, nativeQuery = true)
    int insert(UUID id, UUID customer, UUID restaurant, double lat, double lng, BigDecimal total,
               String key, String fingerprint);

    @Modifying
    @Query(value = """
            INSERT INTO order_status_history (order_id, previous_status, new_status, actor_id)
            VALUES (:id, :previous, :next, :actor)
            """, nativeQuery = true)
    void history(UUID id, String previous, String next, UUID actor);
}
