export type Role = 'CUSTOMER' | 'RESTAURANT' | 'RIDER' | 'ADMIN';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'READY'
  | 'PICKED_UP'
  | 'DELIVERED'
  | 'CANCELLED';

export type PaymentStatus = 'PENDING' | 'SUCCEEDED';

export type DelayCategory =
  | 'AWAITING_PAYMENT'
  | 'AWAITING_RESTAURANT_ACCEPTANCE'
  | 'FOOD_PREPARATION'
  | 'AWAITING_RIDER'
  | 'RIDER_OFFER_PENDING'
  | 'RIDER_EN_ROUTE_TO_PICKUP'
  | 'RIDER_OFFLINE'
  | 'DELIVERY_IN_PROGRESS'
  | 'DISPATCH_FAILURE'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'UNKNOWN';

export interface Session {
  id: string;
  role: Role;
  token: string;
}

export interface Identity {
  id: string;
  role: Role;
}

export interface ApiErrorBody {
  status: number;
  error: string;
  message: string;
}

export interface OrderView {
  id: string;
  status: OrderStatus;
  total: number;
  payment_status: PaymentStatus;
  customer_id: string;
  restaurant_id: string;
  delivery_lat: number;
  delivery_lng: number;
  created_at: string;
  updated_at: string;
  rider_id: string | null;
}

export interface CreateOrderRequest {
  restaurant_id: string;
  delivery_lat: number;
  delivery_lng: number;
  total: number;
}

export interface EvalActor {
  id: string;
  token: string;
  capacity?: number;
}

export interface EvalActorsResponse {
  riders: EvalActor[];
  restaurants: EvalActor[];
  customers: EvalActor[];
}

export interface LocationResponse {
  rider_id: string;
  lat: number;
  lng: number;
  online: boolean;
  last_seen: string;
}

export interface PendingOffer {
  offer_id: string;
  order_id: string;
}

export interface OffersResponse {
  offers: PendingOffer[];
}

export interface AssignmentResponse {
  order_id: string;
  rider_id: string;
  offer_id: string;
  assignment_id: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface TrackingSnapshot {
  order_id: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  rider_id: string | null;
  rider_location: GeoPoint | null;
  rider_online: boolean | null;
  rider_last_seen: string | null;
  eta_seconds: number | null;
  eta_minutes: number | null;
  eta_updated_at: string | null;
  tracking_updated_at: string;
  dispatch_state: string | null;
  status_since: string | null;
  remaining_distance_km?: number | null;
}

export interface SupportAnswer {
  order_id: string;
  answer: string;
  delay_category: DelayCategory;
  stage_overdue: boolean;
  eta_seconds: number | null;
  status: OrderStatus;
  rider_location: GeoPoint | null;
  rider_online: boolean | null;
  rider_last_seen: string | null;
  remaining_distance_km: number | null;
  facts_as_of: string;
}

export interface HealthResponse {
  status: 'UP' | 'DOWN' | string;
}

export interface OperationLogEntry {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  role: Role | 'PUBLIC';
  note?: string;
}
