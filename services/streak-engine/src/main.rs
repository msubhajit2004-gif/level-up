//! LEVEL UP streak engine: a small local HTTP service around `engine::evaluate`.
//!
//! It never talks to Supabase and holds no keys or storage. The web app sends its own habits, completions and goals and gets
//! the penalty state back. It listens on 127.0.0.1 only. Set PORT to change the port (default 8787).

use streak_engine::server::app;

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    println!("shutting down");
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8787);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap_or_else(|e| {
        eprintln!("cannot listen on 127.0.0.1:{port}: {e}");
        std::process::exit(1);
    });
    println!("streak engine listening on http://127.0.0.1:{port}");
    if let Err(e) = axum::serve(listener, app()).with_graceful_shutdown(shutdown_signal()).await {
        eprintln!("server error: {e}");
        std::process::exit(1);
    }
}
