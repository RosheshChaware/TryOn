# Backend API

Base URL: `http://localhost:4000` (in development the frontend reaches it through the Vite proxy at `http://localhost:5173/api`).

All responses are JSON. Errors always look like:

```json
{ "error": { "code": "BAD_REQUEST", "message": "Invalid request parameters", "details": [{ "field": "limit", "message": "..." }] } }
```

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness check |
| GET | `/api/config` | Public, non-secret runtime config for the UI |
| GET | `/api/categories` | Categories with product counts |
| GET | `/api/products` | List / filter / search products |
| GET | `/api/products/:id` | One product |
| GET | `/media/products/*` | Product images (static) |

> **Local-only runtime:** Cloud try-on and `POST /api/ai/token` have been removed (`POST /api/ai/token` returns `404 NOT_FOUND`). Virtual try-on runs locally in the browser using Three.js/WebGL and MediaPipe Tasks Vision.

## GET /api/health

```json
{ "status": "ok", "uptimeSeconds": 42, "timestamp": "2026-12-01T18:00:00.000Z" }
```

## GET /api/config

```json
{
  "storeName": "Smart Mirror",
  "tryOn": { "engine": "local-3d", "configured": true, "offline": true },
  "privacy": {
    "recordsVideo": false,
    "storesCustomerData": false,
    "cloudProcessing": false,
    "notice": "All camera processing, pose tracking, segmentation and 3D garment rendering run locally on this mirror. Nothing is recorded, saved or uploaded."
  }
}
```

## GET /api/categories

```json
{ "items": [{ "slug": "t-shirts", "label": "T-Shirts", "count": 3 }] }
```

## GET /api/products

Query parameters (all optional; unknown parameters are rejected with 400):

| Param | Type | Notes |
|---|---|---|
| `category` | slug | e.g. `jeans`, `traditional-wear` |
| `q` | string ≤ 80 | Case- and accent-insensitive; every word must match name, description, category, colours or tags |
| `limit` | 1–100 | default 50 |
| `offset` | 0–10000 | default 0 |

```json
{
  "items": [
    {
      "id": "chino-khaki",
      "name": "Classic Chino",
      "category": "trousers",
      "price": { "amount": 1899, "currency": "INR" },
      "description": "...",
      "colors": ["Khaki"],
      "sizes": ["28", "30"],
      "image": "/media/products/chino-khaki.webp",
      "tryOn": { "prompt": "Substitute the current pants with ...", "referenceImage": "/media/products/chino-khaki-ref.jpg" },
      "tags": []
    }
  ],
  "total": 23,
  "limit": 50,
  "offset": 0
}
```

## GET /api/products/:id

Returns one product, `404 NOT_FOUND` if unknown, `400` if the id is not a valid slug.
