# Laporan Analisis Implementasi Circuit Breaker
**Mata Kuliah:** Arsitektur Enterprise  
**Topik:** Saga Orchestration E-Commerce Microservices

---

## 1. IDENTIFY: Lokasi dan Konfigurasi Circuit Breaker

Berdasarkan hasil analisis terhadap *codebase* microservices, berikut adalah detail implementasi *Circuit Breaker*:

*   **Lokasi File dan Service:** Logika *Circuit Breaker* diimplementasikan dalam service tersendiri pada *Orchestrator Service*, tepatnya berada di file `orchestrator-service/src/services/circuit-breaker.service.ts` dengan nama kelas `CircuitBreakerService`.
*   **Library yang Digunakan:** Implementasi ini **tidak menggunakan library eksternal** (seperti Opossum atau Resilience4j). Ini adalah *custom implementation* (dibuat dari awal menggunakan TypeScript) yang mengelola status sirkuit secara internal menggunakan struktur data `Map` (`this.breakers`).
*   **Nilai Konfigurasi:** 
    Konfigurasi bawaan yang didefinisikan pada properti `config` di dalam `CircuitBreakerService` adalah sebagai berikut:
    *   `FAILURE_THRESHOLD: 5` — Batas maksimal kegagalan (5 kali) sebelum sirkuit berpindah ke status OPEN.
    *   `SUCCESS_THRESHOLD: 2` — Jumlah keberhasilan berturut-turut yang diperlukan di fase uji coba (HALF-OPEN) untuk menutup kembali sirkuit.
    *   `TIMEOUT_MS: 60000` — Waktu tunggu (1 menit) saat sirkuit dalam keadaan OPEN sebelum mencoba kembali (berpindah ke HALF-OPEN).
    *   `HALF_OPEN_ATTEMPTS: 1` — Parameter bawaan terkait batasan uji coba di status HALF-OPEN.

---

## 2. EXPLAIN: Mekanisme Circuit Breaker

*   **Relasi Pemanggilan (Caller & Target):** 
    Sirkuit ini dipanggil oleh **Saga Orchestrator** (`saga.orchestrator.ts`). Setiap kali Orchestrator mengeksekusi tahapan saga (memanggil *microservice* lain), ia akan menggunakan metode `executeWithFallback` dari *Circuit Breaker*. 
    **Target panggilannya** adalah `CommandDispatcher` (`this.commandDispatcher.dispatch(command)`), yang bertugas meneruskan HTTP *request* ke servis eksternal tujuan (*Order*, *Inventory*, *Payment*, *Shipping*) berdasarkan `command_type` (contoh: `CREATE_ORDER`, `CHARGE_PAYMENT`).
*   **Pemicu Status OPEN (Terbuka):**
    Status berubah menjadi **OPEN** apabila panggilan ke servis target mengalami kegagalan (masuk ke blok `catch` dan melempar error) sebanyak 5 kali (`FAILURE_THRESHOLD`). Ketika status OPEN, sistem akan menghentikan seluruh *request* ke servis target tersebut dan langsung mencatat error, hingga waktu tunggu (`TIMEOUT_MS` selama 60 detik) berlalu.
*   **Apa yang Terjadi di Status HALF-OPEN:**
    Setelah waktu tunggu 60 detik berlalu, panggilan (request) berikutnya yang masuk akan secara otomatis mengubah status menjadi **HALF_OPEN**. Di status uji coba ini:
    *   Sistem membiarkan *request* diteruskan ke servis target.
    *   Jika **sukses**, `successCount` akan bertambah. Jika sukses berturut-turut mencapai `SUCCESS_THRESHOLD` (2 kali), sirkuit dinyatakan pulih dan kembali ke status **CLOSED**.
    *   Jika **gagal** lagi saat `HALF-OPEN`, sirkuit akan langsung kembali ke status **OPEN** tanpa menunggu 5 kali gagal, dan waktu tunggu 60 detik dimulai dari awal.

---

## 3. IDENTIFY: Logika Fallback

Logika eksekusi pada `CircuitBreakerService` sebenarnya dirancang untuk mendukung *fallback* opsional yang diteruskan melalui fungsi argumen `fallback`.

**Bagaimana Fallback Bekerja Saat OPEN:**
1. Jika parameter fungsi `fallback` disertakan dan sirkuit dalam keadaan OPEN, sistem tidak akan melempar error. Ia akan mencetak log `📍 Executing fallback for [serviceName]` lalu mengeksekusi dan mengembalikan hasil (return) dari fungsi *fallback* tersebut.
2. Namun, berdasarkan implementasinya di `saga.orchestrator.ts`, Orchestrator **tidak menyertakan fungsi fallback**.
   
**Bukti Kode di `CircuitBreakerService`:**
```typescript
if (breaker.state === CircuitState.OPEN) {
  if (Date.now() < breaker.nextAttemptTime) {
    this.logger.warn(`⚠️ Circuit breaker OPEN for ${serviceName}`);
    if (fallback) {
      this.logger.log(`📍 Executing fallback for ${serviceName}`);
      return fallback(); // Mengembalikan return dari fungsi opsional fallback
    }
    // Jika tidak ada fallback, sirkuit akan melempar error langsung (Fail-fast)
    throw new Error(`Circuit breaker OPEN for ${serviceName}`);
  }
  // ...
}
```

**Bukti Penggunaan di Orchestrator (`saga.orchestrator.ts`):**
```typescript
const response = await this.circuitBreaker.executeWithFallback(
  command.command_type,
  () => this.commandDispatcher.dispatch(command),
  // Parameter ke-3 (fallback) tidak dikirim / undefined
);
```

**Kesimpulan Fallback:** 
Karena *fallback argument* tidak didefinisikan oleh `SagaOrchestrator`, mekanisme *fallback* murni yang terjadi saat sirkuit **OPEN** adalah sistem akan melempar *exception*: `throw new Error('Circuit breaker OPEN for [serviceName]')`. Error yang langsung dilempar ini (*fail-fast*) akan ditangkap oleh blok `try-catch` milik `dispatchCommandWithRetry`, yang pada gilirannya akan menyebabkan proses *retry* saga dihentikan/gagal, dan memicu mekanisme **Saga Compensation** (`this.compensate(saga_id)`) untuk me-rollback transaksi (*cancel order*, *release stock*, *refund payment*).
