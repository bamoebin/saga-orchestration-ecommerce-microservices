# Laporan Analisis Implementasi Saga Pattern
**Mata Kuliah:** Arsitektur Enterprise  
**Topik:** Saga Orchestration E-Commerce Microservices

---

## 1. IDENTIFY: Tipe Saga yang Diimplementasikan

Beradasarkan analisis *codebase*, sistem *e-commerce* ini mengimplementasikan pola **Saga Orchestration** (bukan *Choreography*).

*   **Justifikasi (*Justification*):**
    Dalam sistem ini, tidak ada mekanisme *event-driven* murni di mana satu servis bereaksi terhadap event dari servis lain (seperti mendengarkan Kafka/RabbitMQ secara independen). Alih-alih, terdapat satu entitas pusat atau "Sutradara" yang mengendalikan dan menginstruksikan setiap *microservice* secara prosedural tentang apa yang harus mereka lakukan.
*   **Servis Orchestrator:**
    Tugas pengendalian terpusat ini dipegang oleh aplikasi **Orchestrator Service**. Secara spesifik, logika utama pengaturannya terletak pada file `orchestrator-service/src/orchestrator/saga.orchestrator.ts` (kelas `SagaOrchestrator`) yang dibantu oleh `command-dispatcher.service.ts` untuk mengirim *HTTP request* secara sinkron.

---

## 2. EXPLAIN: Mekanisme Saga secara Bertahap

*   **Layanan (*Services*) yang Terlibat:**
    1. `API Gateway`: Menerima request awal dari pengguna dan meneruskannya ke Orchestrator.
    2. `Orchestrator Service`: Pusat kendali (*Saga Manager*).
    3. `Order Service`: Mengelola pembuatan dan pembatalan data pesanan.
    4. `Inventory Service`: Mengelola reservasi dan pelepasan stok barang.
    5. `Payment Service`: Mengelola penagihan dan pengembalian dana (*refund*).
    6. `Shipping Service`: Mengelola proses pengiriman dan pelacakan barang.

*   **Langkah-langkah Eksekusi (Mekanisme):**
    1. **Step 1:** Orchestrator memulai Saga dan mengirim perintah `CREATE_ORDER` ke *Order Service*. Servis ini melakukan transaksi lokal untuk menyimpan `order` berstatus PENDING.
    2. **Step 2:** Jika sukses, Orchestrator lanjut mengirim `RESERVE_STOCK` ke *Inventory Service*. Servis ini memverifikasi stok dan membuat entitas reservasi (memotong stok tersedia).
    3. **Step 3:** Jika sukses, Orchestrator mengirim `CHARGE_PAYMENT` ke *Payment Service*. Servis ini menyimpan status tagihan COMPLETED.
    4. **Step 4:** Terakhir, Orchestrator mengirim `CREATE_SHIPMENT` ke *Shipping Service* untuk menghasilkan nomor pelacakan (resi).

*   **Happy Path (Semua Langkah Sukses):**
    `CREATE_ORDER` ➔ `RESERVE_STOCK` ➔ `CHARGE_PAYMENT` ➔ `CREATE_SHIPMENT` ➔ Saga berakhir dan ditandai sebagai **COMPLETED**.

*   **Failure Path (Simulasi Kegagalan dan Kompensasi):**
    Di dalam sistem ini, tahap manapun dapat gagal (khususnya *Payment* memiliki *chance* gagal 10% dan *Shipping* 20%, atau mati server/ *Circuit Breaker OPEN*).
    Jika contohnya **Payment Service** gagal memproses pembayaran, maka:
    *   Orchestrator langsung menghentikan aliran (*abort*).
    *   Saga berubah status menjadi `COMPENSATING`.
    *   Orchestrator melihat histori langkah yang *sudah sukses sebelumnya* dan memicu **Kompensasi (*Compensating Transactions*)** secara mundur:
        1. Memanggil `RELEASE_STOCK` ke Inventory (mengembalikan stok).
        2. Memanggil `CANCEL_ORDER` ke Order (mengubah status pesanan jadi dibatalkan).
    *   Setelah kompensasi selesai, Saga ditandai sebagai **FAILED**.

---

## 3. SHOW: Transisi Status (State Transitions)

*   **Aliran Transisi Status (State Sequence):**
    Berikut adalah perubahan *state* yang terjadi seiring berjalannya saga pada *Happy Path*:
    1. `INIT` (Saga baru dibuat)
    2. `ORDER_CREATED` (Setelah `CREATE_ORDER` sukses)
    3. `STOCK_RESERVED` (Setelah `RESERVE_STOCK` sukses)
    4. `PAYMENT_COMPLETED` (Setelah `CHARGE_PAYMENT` sukses)
    5. `SHIPPING_CREATED` (Setelah `CREATE_SHIPMENT` sukses)
    6. **`COMPLETED`** (Status akhir jika semua tahapan selesai)

    Namun, jika terjadi kegagalan di tengah jalan (*Failure Path*):
    *   Contoh gagal di pengiriman: `ORDER_CREATED` ➔ `STOCK_RESERVED` ➔ `PAYMENT_COMPLETED` ➔ [GAGAL] ➔ **`COMPENSATING`** (sedang proses *rollback*) ➔ **`FAILED`** (status akhir).

*   **Manajemen Status:**
    Seluruh pelacakan *state* dan jejak historis (`step_history`) ini direkam dan dikelola secara eksklusif oleh **Orchestrator Service**. Data tersebut disimpan ke dalam PostgreSQL (*database* khusus `orchestrator_db`) melalui entitas `SagaEntity` (`saga.entity.ts`). Microservices lain tidak tahu menahu mengenai *state saga* secara keseluruhan, karena mereka hanya mengeksekusi perintah lokal.

---

## 4. GENERATE: Skenario Pengujian Postman

Berikut adalah skenario pengujian komprehensif untuk memverifikasi fungsionalitas Saga Orchestrator menggunakan Postman.

### Skenario A (Happy Path): Transaksi Sukses Sepenuhnya

Skenario ini memastikan bahwa tahapan `CREATE_ORDER`, `RESERVE_STOCK`, `CHARGE_PAYMENT`, dan `CREATE_SHIPMENT` berhasil dieksekusi secara berurutan.

*   **Langkah 1: Inisiasi Transaksi (Checkout)**
    *   **HTTP Method:** `POST`
    *   **URL:** `http://localhost:3000/api/v1/orders/checkout`
    *   **Headers:** `Content-Type: application/json`
    *   **Request Body:**
        ```json
        {
          "user_id": "123e4567-e89b-12d3-a456-426614174000",
          "items": [
            {
              "product_id": "987e6543-e21b-12d3-a456-426614174111",
              "quantity": 2,
              "price": 50000
            }
          ],
          "payment_method": "CREDIT_CARD",
          "shipping_address": "Jl. Ganesha No. 10, Bandung"
        }
        ```
    *   **Expected Response:** Mengembalikan JSON berisi `saga_id` dan status `started`. Salin `saga_id` tersebut.

*   **Langkah 2: Verifikasi Status Akhir**
    *   *Tunggu sekitar 3-5 detik agar proses asinkron saga selesai.*
    *   **HTTP Method:** `GET`
    *   **URL:** `http://localhost:3000/api/v1/orders/saga/<masukkan_saga_id>`
    *   **Expected Final State:**
        Atribut `"current_state"` harus bernilai `"COMPLETED"`. Array `"step_history"` harus memiliki 4 entri secara lengkap (`ORDER_CREATED`, `STOCK_RESERVED`, `PAYMENT_COMPLETED`, dan `SHIPPING_CREATED`).

### Skenario B (Failure + Compensation): Simulasi Kegagalan di Tengah Saga

Skenario ini mendemonstrasikan bagaimana Orchestrator bereaksi ketika salah satu servis mengembalikan status gagal di tengah jalan, lalu secara cerdas memicu transaksi kompensasi (*rollback*).

*   **Langkah 1: Memicu Kegagalan (Failure)**
    *   Sistem secara bawaan (*hardcoded*) memiliki peluang gagal 10% di *Payment Service* dan 20% di *Shipping Service* sebagai simulasi logika bisnis (misal: penolakan kartu kredit atau kurir tidak tersedia).
    *   Kirim request `POST` yang sama persis dengan **Skenario A**.
    *   Lakukan *hit* (kirim) berulang kali secara konstan hingga Anda mendapatkan satu transaksi yang tidak beruntung dan terkena algoritma *random failure* tersebut.

*   **Langkah 2: Verifikasi Efek Kompensasi (Rollback)**
    *   Lakukan `GET` menggunakan `saga_id` dari transaksi yang terkena kegagalan tersebut.
    *   **Expected Final State:**
        Atribut `"current_state"` harus bernilai `"FAILED"`.
    *   **Expected Compensating Actions:**
        Lihatlah terminal yang menjalankan perintah `docker compose logs orchestrator-service`. Anda akan melihat log yang dengan jelas menunjukkan bahwa saat terjadi *Command failed*, Orchestrator secara otomatis mengeksekusi kompensasi secara terbalik (*reverse order*):
        1. Memanggil `RELEASE_STOCK` ke *Inventory Service* untuk membatalkan potongan stok.
        2. Memanggil `CANCEL_ORDER` ke *Order Service* untuk membatalkan pesanan.
