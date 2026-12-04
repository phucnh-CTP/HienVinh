# THIẾT KẾ KIẾN TRÚC TỔNG THỂ HỆ THỐNG (SYSTEM ARCHITECTURE)
## HỆ THỐNG CẨM NANG THỰC HÀNH VÀ TƯ VẤN THUẾ HIỂN VINH

**Phiên bản:** 1.0.0  
**Giai đoạn:** Giai đoạn 0 – Discovery & Architecture Validation

---

## 1. Mô hình Kiến trúc Tổng thể
Hệ thống được thiết kế theo mô hình **Hybrid Microservices + Event-Driven Pipeline**, triển khai ở giai đoạn MVP dưới dạng **Modular Monolith** có ranh giới module tách biệt hoàn toàn giữa Frontend và Backend qua REST API `/api/v1/*`.

### Sơ đồ Kiến trúc Phân lớp

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                        PRESENTATION LAYER (React + TypeScript)                    │
│  ┌─────────────────────────┐ ┌─────────────────────────┐ ┌─────────────────────┐  │
│  │   Public Portal (SME/   │ │  Agent/Expert Workspace │ │  Admin / CMS Portal │  │
│  │        HKD)             │ │   (Call Center & CRM)   │ │ (Knowledge & Graph) │  │
│  └────────────┬────────────┘ └────────────┬────────────┘ └──────────┬──────────┘  │
└───────────────┼───────────────────────────┼─────────────────────────┼─────────────┘
                │                           │                         │
                ▼             HTTPS REST API (/api/v1/*)              ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                     API GATEWAY & SECURITY MIDDLEWARE LAYER                       │
│   • JWT Bearer Authentication   • RBAC + ABAC Policy Engine                       │
│   • Hard Namespace Enforcer     • PII Masking / Unmasking Filter                  │
└──────┬────────────────────┬──────────────────────┬─────────────────────────┬──────┘
       ▼                    ▼                      ▼                         ▼
┌──────────────┐   ┌─────────────────┐   ┌───────────────────┐   ┌──────────────────┐
│      AI      │   │ DETERMINISTIC   │   │ 4-VAULT KNOWLEDGE │   │ CALL CENTER &    │
│ ORCHESTRATOR │   │   TAX ENGINE    │   │  & LEGAL GRAPH    │   │  DATA FLYWHEEL   │
│  (Workflow)  │   │ (Zero-LLM Math) │   │     SERVICE       │   │    PIPELINE      │
└──────┬───────┘   └────────┬────────┘   └─────────┬─────────┘   └─────────┬────────┘
       │                    │                      │                       │
       ▼                    ▼                      ▼                       ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│                    PERSISTENCE LAYER (Cloud SQL PostgreSQL)                       │
│  • Vault 1: legal_documents, legal_nodes, legal_edges                             │
│  • Vault 2: expert_documents (sensitivity = INTERNAL_ONLY)                        │
│  • Vault 3: qa_call_records (PII masked, legal_node_ids)                          │
│  • Vault 4: practice_handbooks (SME / HKD, versioned, editorial state)            │
│  • Engine : tax_rules_versioned, audit_trails, tickets, context_cards, drafts     │
└───────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Báo cáo Đối chiếu và Điều chỉnh Hạ tầng Thực thi (Architecture Alignment Note)

Theo đúng quy định tại **Phần X – Yêu cầu bắt đầu thực hiện** của Master Prompt, dưới đây là thuyết minh kỹ thuật về việc thích ứng stack thực thi trên môi trường Cloud Run hiện tại:

- **Yêu cầu gốc**: Tách biệt hoàn toàn Frontend (React/TypeScript) và Backend (đề xuất Python FastAPI + PostgreSQL), bảo toàn 6 nguyên tắc kiến trúc nền tảng.
- **Vấn đề phát hiện trên môi trường Runtime hiện tại**: Container vận hành trực tiếp (Live Execution Environment) được cấu hình chuẩn trên Node.js (`tsx server.ts`, cổng 3000) kết nối trực tiếp với **Google Cloud SQL for PostgreSQL** qua Unix Domain Socket (`SQL_HOST`) và **Drizzle ORM**.
- **Phương án đề xuất & Triển khai**:
  - Giữ nguyên tuyệt đối kiến trúc **Tách biệt Frontend và Backend qua REST API `/api/v1/*` kèm tài liệu OpenAPI 3.0**.
  - Triển khai Backend bằng **TypeScript Modular Monolith (Express REST API + Drizzle ORM + Cloud SQL PostgreSQL)** với cấu trúc module ánh xạ 1-1 với thiết kế FastAPI (`iam`, `knowledge-vaults`, `legal-graph`, `tax-engine`, `ai-orchestrator`, `call-center`, `audio-flywheel`, `audit-trail`).
- **Tác động & Rủi ro**: Không làm thay đổi bất kỳ luồng nghiệp vụ, schema dữ liệu hay nguyên tắc bảo mật nào; trái lại giúp toàn bộ 4 Kho dữ liệu, Tax Calculation Engine và AI Orchestrator **chạy thực tế 100% trên cơ sở dữ liệu PostgreSQL thật** ngay lập tức.
- **Cách bảo toàn yêu cầu nghiệp vụ**:
  1. Cách ly cứng `SME` và `HKD` ở cả tầng Token, API Middleware và SQL WHERE clause.
  2. Tách riêng 4 bảng vật lý cho 4 Kho dữ liệu (`legal_nodes`, `expert_docs`, `qa_call_history`, `handbooks`) với bộ lọc `HardNamespaceGuard`.
  3. Module `TaxCalculationEngine` viết bằng mã nguồn xác định thuần túy, có bộ kiểm thử tự động (Unit Tests) đối chiếu kết quả.
