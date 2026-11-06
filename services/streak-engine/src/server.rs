//! The HTTP layer, kept in the library so tests can drive it without opening a socket.

use crate::engine::{Input, evaluate};
use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    http::{HeaderValue, Method, StatusCode, header},
    routing::{get, post},
};
use serde_json::{Value, json};
use tower_http::cors::{AllowOrigin, CorsLayer};

/// Largest request body accepted (20,000 completions fit well inside this).
pub const MAX_BODY_BYTES: usize = 1024 * 1024;

/// Only pages served from this machine may call the service (any port: the web app uses 3000, 3100, ...).
/// The host must be exactly `localhost` or `127.0.0.1`; look-alikes such as `localhost.evil.com` are refused.
pub fn is_local_origin(origin: &HeaderValue) -> bool {
    let Ok(o) = origin.to_str() else { return false };
    let Some(rest) = o.strip_prefix("http://") else { return false };
    let host = rest.split(':').next().unwrap_or("");
    host == "localhost" || host == "127.0.0.1"
}

async fn health() -> Json<Value> {
    Json(json!({ "ok": true, "service": "level-up-streak-engine" }))
}

async fn evaluate_handler(Json(input): Json<Input>) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    match evaluate(&input) {
        Ok(out) => Ok(Json(serde_json::to_value(out).expect("output serializes"))),
        Err(msg) => Err((StatusCode::BAD_REQUEST, Json(json!({ "error": msg })))),
    }
}

pub fn app() -> Router {
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(|o, _| is_local_origin(o)))
        .allow_methods([Method::GET, Method::POST])
        .allow_headers([header::CONTENT_TYPE]);
    Router::new()
        .route("/health", get(health))
        .route("/v1/evaluate", post(evaluate_handler))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(cors)
}
