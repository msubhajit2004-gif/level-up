//! LEVEL UP streak engine: a small local HTTP service around `engine::evaluate`.
//!
//! It never talks to Supabase and holds no keys or storage. The web app sends its own habits, completions and goals and gets
//! the penalty state back. It listens on 127.0.0.1 only. Set PORT to change the port (default 8787).

use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    http::{HeaderValue, StatusCode},
    routing::{get, post},
};
use serde_json::{Value, json};
use streak_engine::engine::{Input, evaluate};
use tower_http::cors::{AllowOrigin, CorsLayer};

/// Only pages served from this machine may call the service (any port: the web app uses 3000, 3100, ...).
fn is_local_origin(origin: &HeaderValue) -> bool {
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
        .allow_methods([axum::http::Method::GET, axum::http::Method::POST])
        .allow_headers([axum::http::header::CONTENT_TYPE]);
    Router::new()
        .route("/health", get(health))
        .route("/v1/evaluate", post(evaluate_handler))
        .layer(DefaultBodyLimit::max(1024 * 1024))
        .layer(cors)
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8787);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap_or_else(|e| {
        eprintln!("cannot listen on 127.0.0.1:{port}: {e}");
        std::process::exit(1);
    });
    println!("streak engine listening on http://127.0.0.1:{port}");
    axum::serve(listener, app()).await.expect("server error");
}
