# Product image credits and licence

## Photographs (18 products)

The product photographs are from the **Clothing Dataset** by Alexey Grigorev and contributors:
<https://github.com/alexeygrigorev/clothing-dataset>

Licence: **CC0 1.0 Universal (public domain dedication)**. The dataset's licence file states it can be "freely used for any purpose, including commercial". No attribution is legally required; this credit is a courtesy.

What we changed: the background was removed with [rembg](https://github.com/danielgatis/rembg) (U²-Net / IS-Net models, Apache-2.0) and the garment placed on plain white. Each image was then **upscaled** from the dataset's 400×533 originals to 768×1024 so it meets Decart's minimum reference size of 512 px, and exported with `npm run images:import` (`<id>.webp` for display, `<id>-ref.jpg` as the AI reference).

These are real photos of real used garments, taken by members of the public. They are fine for demos and testing, but they are **not studio product photography**: some are slightly soft from the upscale, and creases or hanger shapes are visible. Replace them with your own store photos before going live (see `README.md` §4, "Adding product photos").

| Product id | Dataset image (`images/<file>`) |
|---|---|
| `essential-crew-tee-red` | `e396a61a-8045-4565-a6f1-a89cd5aab7f3.jpg` |
| `boxy-tee-olive` | `e976a8f6-6731-485f-8a9a-2872a5208818.jpg` |
| `striped-tee-mocha` | `a9894b31-1487-46e2-9a87-c831058b4798.jpg` |
| `oxford-shirt-sky` | `57ee7a69-2895-4752-9f8c-e796ae63f91e.jpg` |
| `dress-shirt-pearl` | `dc5a3af4-733f-4f4c-95e4-7da9b430397d.jpg` |
| `flannel-check-shirt` | `bc492f26-f7d2-4065-92fb-65b6df7b4ea5.jpg` |
| `slim-jeans-indigo` | `4e6276b7-564c-4a32-9218-13cfc9148263.jpg` |
| `skinny-jeans-light` | `97074b7f-706a-4c17-b875-bd9baa5bed0e.jpg` |
| `black-skinny-jeans` | `f50f1ab8-e2b4-4f80-9f83-8cb97b51fdea.jpg` |
| `chino-stone` | `49eb3fa7-099d-45e8-88b0-35b60b42e386.jpg` |
| `formal-trouser-grey` | `e360d7df-90fc-4de0-bc17-e8924cbe7222.jpg` |
| `cargo-jogger-navy` | `2d88dcfb-2418-49fa-82b2-b5d4500ed542.jpg` |
| `denim-jacket-indigo` | `665eb04c-f6ca-41b1-93c7-390124f21243.jpg` |
| `bomber-jacket-black` | `43ac2647-95bc-4174-b9c1-0518a5024ed2.jpg` |
| `utility-jacket-charcoal` | `ccb1280e-ae73-4884-b9bb-a73be3fac285.jpg` |
| `fleece-hoodie-grey` | `a8319ee8-8a4f-4df0-9598-3a687a018494.jpg` |
| `pullover-hoodie-navy` | `e2d5c118-6989-4682-b822-3171074af425.jpg` |
| `zip-hoodie-white` | `3975a9b1-ef23-4688-95f8-3500c1850c1b.jpg` |

## Illustrations (3 products, Traditional Wear)

`cotton-kurta-white.svg`, `silk-kurta-maroon.svg` and `nehru-jacket-teal.svg` are original vector illustrations made by `backend/scripts/generate-product-art.mjs` for this project. No openly licensed photo of a kurta or Nehru jacket could be found from a source reachable during development. These products therefore have **no AI reference image** (`referenceImage: null`) and are tried on from their text prompt only. The illustrations are never sent to the AI.
