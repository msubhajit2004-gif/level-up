//! Audit tests for the HTTP layer: request handling, errors, CORS and concurrent requests. No socket is opened.

use axum::{
    body::Body,
    http::{Request, StatusCode, header},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use streak_engine::server::{MAX_BODY_BYTES, app};
use tower::ServiceExt;

async fn send(req: Request<Body>) -> (StatusCode, String, axum::http::HeaderMap) {
    let res = app().oneshot(req).await.unwrap();
    let (parts, body) = res.into_parts();
    let bytes = body.collect().await.unwrap().to_bytes();
    (parts.status, String::from_utf8_lossy(&bytes).into_owned(), parts.headers)
}

fn post_json(body: String) -> Request<Body> {
    Request::post("/v1/evaluate").header(header::CONTENT_TYPE, "application/json").body(Body::from(body)).unwrap()
}

fn sample() -> Value {
    json!({
        "today": "2026-11-06",
        "habits": [{ "id": "a", "title": "Read" }],
        "completions": [
            { "habit_id": "a", "day": "2026-11-01" }, { "habit_id": "a", "day": "2026-11-02" }, { "habit_id": "a", "day": "2026-11-03" }
        ],
        "goals": [{ "id": "g", "title": "Ship", "target_date": "2026-11-03", "completed_at": null }]
    })
}

#[tokio::test]
async fn health_and_a_valid_evaluation() {
    let (s, body, _) = send(Request::get("/health").body(Body::empty()).unwrap()).await;
    assert_eq!(s, StatusCode::OK);
    assert!(body.contains("\"ok\":true"));

    let (s, body, _) = send(post_json(sample().to_string())).await;
    assert_eq!(s, StatusCode::OK);
    let v: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(v["penalty_points"], 12); // habit miss 2+3, goal 10, minus 3 active days
    assert_eq!(v["level_down"], false);
    assert_eq!(v["events"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn bad_requests_get_client_errors_and_never_crash_the_service() {
    // malformed JSON
    let (s, _, _) = send(post_json("{not json".into())).await;
    assert!(s.is_client_error(), "malformed json -> {s}");
    // missing field
    let (s, _, _) = send(post_json(json!({ "today": "2026-11-06" }).to_string())).await;
    assert!(s.is_client_error(), "missing fields -> {s}");
    // wrong types
    let (s, _, _) = send(post_json(json!({ "today": 5, "habits": [], "completions": [], "goals": [] }).to_string())).await;
    assert!(s.is_client_error());
    // invalid date inside valid JSON is a 400 with a message
    let (s, body, _) = send(post_json(json!({ "today": "2026-02-30", "habits": [], "completions": [], "goals": [] }).to_string())).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    assert!(body.contains("error"));
    // non-ASCII date must not panic the handler
    let (s, _, _) = send(post_json(json!({ "today": "20é6-11-06", "habits": [], "completions": [], "goals": [] }).to_string())).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
    // wrong content type
    let req = Request::post("/v1/evaluate").header(header::CONTENT_TYPE, "text/plain").body(Body::from(sample().to_string())).unwrap();
    assert_eq!(send(req).await.0, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    // wrong method and unknown route
    assert_eq!(send(Request::get("/v1/evaluate").body(Body::empty()).unwrap()).await.0, StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(send(Request::get("/nope").body(Body::empty()).unwrap()).await.0, StatusCode::NOT_FOUND);
    // and the service still answers afterwards
    assert_eq!(send(post_json(sample().to_string())).await.0, StatusCode::OK);
}

#[tokio::test]
async fn oversized_bodies_are_refused() {
    let filler = "x".repeat(MAX_BODY_BYTES + 10);
    let big = json!({ "today": "2026-11-06", "habits": [{ "id": "a", "title": filler }], "completions": [], "goals": [] });
    assert_eq!(send(post_json(big.to_string())).await.0, StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test]
async fn cors_allows_only_local_pages() {
    let preflight = |origin: &str| {
        Request::builder()
            .method("OPTIONS")
            .uri("/v1/evaluate")
            .header(header::ORIGIN, origin)
            .header("access-control-request-method", "POST")
            .header("access-control-request-headers", "content-type")
            .body(Body::empty())
            .unwrap()
    };
    for ok in ["http://localhost:3000", "http://localhost:3100", "http://127.0.0.1:3000", "http://localhost"] {
        let (_, _, h) = send(preflight(ok)).await;
        assert_eq!(h.get("access-control-allow-origin").map(|v| v.to_str().unwrap()), Some(ok), "{ok} should be allowed");
    }
    for bad in ["http://evil.example", "https://localhost:3000", "http://localhost.evil.com", "http://localhost@evil.com", "http://127.0.0.1.evil.com", "null", "http://[::1]:3000"] {
        let (_, _, h) = send(preflight(bad)).await;
        assert!(h.get("access-control-allow-origin").is_none(), "{bad} must not be allowed");
    }
}

#[tokio::test]
async fn many_concurrent_requests_all_get_the_same_correct_answer() {
    let expected = send(post_json(sample().to_string())).await.1;
    let mut set = tokio::task::JoinSet::new();
    for _ in 0..200 {
        let body = sample().to_string();
        set.spawn(async move { send(post_json(body)).await });
    }
    let mut ok = 0;
    while let Some(r) = set.join_next().await {
        let (s, body, _) = r.expect("a request task panicked");
        assert_eq!(s, StatusCode::OK);
        assert_eq!(body, expected, "concurrent answers diverged");
        ok += 1;
    }
    assert_eq!(ok, 200);
}

#[tokio::test]
async fn bad_requests_mixed_into_concurrent_good_ones_do_not_disturb_them() {
    let expected = send(post_json(sample().to_string())).await.1;
    let mut set = tokio::task::JoinSet::new();
    for i in 0..100 {
        set.spawn(async move {
            if i % 3 == 0 {
                let (s, _, _) = send(post_json("garbage".into())).await;
                (false, s, String::new())
            } else {
                let (s, b, _) = send(post_json(sample().to_string())).await;
                (true, s, b)
            }
        });
    }
    while let Some(r) = set.join_next().await {
        let (good, s, body) = r.unwrap();
        if good {
            assert_eq!(s, StatusCode::OK);
            assert_eq!(body, expected);
        } else {
            assert!(s.is_client_error());
        }
    }
}
