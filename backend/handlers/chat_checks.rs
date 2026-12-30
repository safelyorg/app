//! Chat checks (services/features/chat_checks.rs): a vendor or merchant
//! checked from a WhatsApp Web chat with the Safely extension. Any
//! signed-in user (Free too: "Check now" counts one of its scans).
//!
//! - POST /api/v1/chat-checks                  {kind, chat_name, language}
//!   start, or open the one already going for this chat
//! - GET  /api/v1/chat-checks/{id}             the questions, answers and result
//! - POST /api/v1/chat-checks/{id}/messages    {messages: [{id, me, text, at}]}
//!   the chat's new messages; Claude fills in the answers it finds
//! - POST /api/v1/chat-checks/{id}/answer      {field, value, skip}
//!   the user typed an answer or skipped a question
//! - POST /api/v1/chat-checks/{id}/asked       {field} put in the chat
//! - POST /api/v1/chat-checks/{id}/run         "Check now" (one scan)
//! - POST /api/v1/chat-checks/{id}/report      {report_type, description}
//!   "Report it" (any plan)
//! - POST /api/v1/chat-checks/{id}/again       {start_over}
//!   "Check again" (answers kept) / "Start over" after a result

use crate::services::features::auth::extract_user_id;
use crate::services::features::chat_checks::{
    AgainRequest, AnswerRequest, AskedRequest, MessagesRequest, StartRequest, add_messages, again,
    chat_state, mark_asked, report, run, set_answer, start,
};
use crate::services::features::vendors::{ReportRequest, VendorError};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde_json::{Value, json};
use sqlx::{Pool, Postgres};
use uuid::Uuid;

type Reply = (StatusCode, Json<Value>);

async fn signed_in(pool: &Pool<Postgres>, headers: &HeaderMap) -> Result<Uuid, Reply> {
    match extract_user_id(headers, pool).await {
        Ok(Some(id)) => Ok(id),
        Ok(None) => Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "unauthorized" })),
        )),
        Err(_) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "internal_error" })),
        )),
    }
}

fn failed(e: VendorError) -> Reply {
    let status = match e {
        VendorError::NotFound => StatusCode::NOT_FOUND,
        VendorError::WrongStatus => StatusCode::CONFLICT,
        VendorError::BadInput("scan_limit_reached") => StatusCode::PAYMENT_REQUIRED,
        VendorError::Database(ref m) => {
            eprintln!("Safely: chat check request failed: {m}");
            StatusCode::INTERNAL_SERVER_ERROR
        }
        _ => StatusCode::BAD_REQUEST,
    };
    (status, Json(json!({ "error": e.code() })))
}

pub async fn post_chat_start(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Json(req): Json<StartRequest>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    start(&pool, user, req).await.map(Json).map_err(failed)
}

pub async fn get_chat_check(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    chat_state(&pool, user, id).await.map(Json).map_err(failed)
}

pub async fn post_chat_messages(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<MessagesRequest>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    add_messages(&pool, user, id, req)
        .await
        .map(Json)
        .map_err(failed)
}

pub async fn post_chat_answer(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<AnswerRequest>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    set_answer(&pool, user, id, req)
        .await
        .map(Json)
        .map_err(failed)
}

pub async fn post_chat_asked(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<AskedRequest>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    mark_asked(&pool, user, id, req)
        .await
        .map(Json)
        .map_err(failed)
}

pub async fn post_chat_run(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    run(&pool, user, id).await.map(Json).map_err(failed)
}

pub async fn post_chat_report(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<ReportRequest>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    report(&pool, user, id, req).await.map(Json).map_err(failed)
}

pub async fn post_chat_again(
    State(pool): State<Pool<Postgres>>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(req): Json<AgainRequest>,
) -> Result<Json<Value>, Reply> {
    let user = signed_in(&pool, &headers).await?;
    again(&pool, user, id, req).await.map(Json).map_err(failed)
}
