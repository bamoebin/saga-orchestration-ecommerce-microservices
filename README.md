# 🚀 Saga Orchestration E-Commerce Microservices

Implementasi lengkap **Saga Orchestration Pattern** untuk alur checkout e-commerce menggunakan **NestJS**, **TypeORM**, dan **PostgreSQL**, dilengkapi dengan **Circuit Breaker**, **Retry Logic with Exponential Backoff**, dan **Compensation Transactions**.

---

## 📊 Arsitektur

```
Client
  │
  ▼
┌─────────────────┐
│   API Gateway   │  :3000  — Menerima request HTTP dari client
│   (NestJS)      │
└────────┬────────┘
         │ HTTP POST /saga/start
         ▼
┌─────────────────────────────────────────────────────────┐
│              Orchestrator Service  :3001                │
│                                                         │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐ │
│  │ SagaOrches-  │  │ Circuit      │  │ Command       │ │
│  │ trator       │→ │ Breaker      │→ │ Dispatcher    │ │
│  └──────────────┘  └──────────────┘  └───────┬───────┘ │
│         │ Saga State (PostgreSQL)             │         │
└─────────┼───────────────────────────────────-┼─────────┘
          │ State Machine                       │ HTTP Command
          │                          ┌──────────┼──────────────┐
          │                          ▼          ▼              ▼
          │                   ┌──────────┐ ┌──────────┐ ┌──────────┐
          │                   │  Order   │ │Inventory │ │ Payment  │
          │                   │  :3002   │ │  :3003   │ │  :3004   │
          │                   └──────────┘ └──────────┘ └──────────┘
          │                                                ┌──────────┐
          │                                                │ Shipping │
          └────────────────────────────────────────────────│  :3005   │
                                                           └──────────┘
```

### Alur Saga (Happy Path)
```
INIT → CREATE_ORDER → RESERVE_STOCK → CHARGE_PAYMENT → CREATE_SHIPMENT → COMPLETED
```

### Alur Kompensasi (Rollback)
```
Jika gagal di PAYMENT_COMPLETED → REFUND_PAYMENT + RELEASE_STOCK + CANCEL_ORDER → FAILED
Jika gagal di STOCK_RESERVED   → RELEASE_STOCK + CANCEL_ORDER → FAILED
Jika gagal di ORDER_CREATED    → CANCEL_ORDER → FAILED
```

---

## 🛠️ Teknologi

| Komponen       | Teknologi                        |
|----------------|----------------------------------|
| Framework      | NestJS 10 + TypeScript 5         |
| Database       | PostgreSQL 15 (via TypeORM 0.3)  |
| HTTP Client    | Axios (@nestjs/axios)            |
| Containerisasi | Docker + Docker Compose          |
| Pattern        | Saga Orchestration               |
| Resilience     | Circuit Breaker + Retry (Exp. Backoff) |

---

## 🚀 Cara Menjalankan

### Prasyarat
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) sudah terinstall dan berjalan
- Git Bash / Terminal

### Langkah 1 — Clone & Masuk ke Direktori
```bash
cd saga-orchestration-ecommerce-microservices
```

### Langkah 2 — Build & Jalankan Semua Service
```bash
docker-compose up --build
```

> Proses ini akan:
> 1. Meng-build image Docker untuk semua 6 service
> 2. Menjalankan PostgreSQL dan menunggu hingga sehat (healthy)
> 3. Menjalankan seluruh microservice secara bersamaan

### Langkah 3 — Verifikasi Service Berjalan

Semua service berjalan bila log menampilkan:
```
saga_api_gateway        | 🚀 API Gateway running on port 3000
saga_orchestrator       | 🚀 Orchestrator Service running on port 3001
saga_order_service      | 🚀 Order Service running on port 3002
saga_inventory_service  | 🚀 Inventory Service running on port 3003
saga_payment_service    | 🚀 Payment Service running on port 3004
saga_shipping_service   | 🚀 Shipping Service running on port 3005
```

### Menghentikan Service
```bash
docker-compose down
```

### Menghentikan & Menghapus Data (Volume)
```bash
docker-compose down -v
```

---

## 📡 API Endpoints

### 1. Memulai Checkout (Saga)

**POST** `http://localhost:3000/api/v1/orders/checkout`

**Request Body:**
```json
{
  "user_id": "user-123",
  "items": [
    {
      "product_id": "prod-abc",
      "quantity": 2,
      "price": 50000
    }
  ],
  "total_amount": 100000
}
```

**Response:**
```json
{
  "saga_id": "550e8400-e29b-41d4-a716-446655440000",
  "status": "started"
}
```

### 2. Cek Status Saga

**GET** `http://localhost:3000/api/v1/orders/saga/:saga_id`

**Response:**
```json
{
  "saga_id": "550e8400-e29b-41d4-a716-446655440000",
  "order_id": "...",
  "current_state": "COMPLETED",
  "step_history": [...],
  "created_at": "2026-01-01T00:00:00.000Z",
  "updated_at": "2026-01-01T00:00:00.000Z"
}
```

**State yang mungkin:** `INIT` | `ORDER_CREATED` | `STOCK_RESERVED` | `PAYMENT_COMPLETED` | `SHIPPING_CREATED` | `COMPLETED` | `COMPENSATING` | `FAILED`

---

## 🔧 Fitur Resilience

### Circuit Breaker
Setiap panggilan ke domain service dilindungi Circuit Breaker dengan konfigurasi:
- **Failure Threshold:** 5 kegagalan → Circuit OPEN
- **Timeout:** 60 detik sebelum mencoba kembali (HALF_OPEN)
- **Success Threshold:** 2 keberhasilan berturut-turut → Circuit CLOSED

### Retry dengan Exponential Backoff
Jika sebuah command gagal, orchestrator akan mencoba ulang hingga 3 kali dengan jeda:
- Percobaan 1: 1 detik
- Percobaan 2: 2 detik
- Percobaan 3: 4 detik

### Compensation Transaction (Saga Rollback)
Jika terjadi kegagalan di tahap manapun, orchestrator secara otomatis menjalankan transaksi kompensasi untuk membatalkan langkah-langkah yang sudah berhasil, memastikan data tetap konsisten.

---

## 🗂️ Struktur Direktori

```
saga-orchestration-ecommerce-microservices/
├── api-gateway/              # Pintu masuk HTTP client (port 3000)
│   ├── src/
│   │   ├── controllers/      # OrderController
│   │   ├── services/         # OrderService (forward ke orchestrator)
│   │   └── main.ts
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
│
├── orchestrator-service/     # Saga Orchestrator (port 3001)
│   ├── src/
│   │   ├── controllers/      # SagaController
│   │   ├── entities/         # SagaEntity (state di PostgreSQL)
│   │   ├── orchestrator/     # SagaOrchestrator (state machine)
│   │   └── services/         # CircuitBreakerService, CommandDispatcher
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
│
├── order-service/            # Domain Order (port 3002)
├── inventory-service/        # Domain Inventory (port 3003)
├── payment-service/          # Domain Payment (port 3004)
├── shipping-service/         # Domain Shipping (port 3005)
│
├── shared-library/           # Types, DTO, Filter yang digunakan bersama
├── docker-compose.yml
└── setup_ecommerce.sh        # Script generator boilerplate ini
```

---

## 🐛 Catatan Simulasi

- **Payment Service** memiliki tingkat keberhasilan **90%** (simulasi). 10% kemungkinan akan memicu rollback/compensation.
- **Shipping Service** memiliki tingkat keberhasilan **80%**. 20% kemungkinan akan memicu rollback/compensation.
- **Inventory Service** akan membuat inventori dummy (1000 unit) secara otomatis jika produk belum ada di database.
