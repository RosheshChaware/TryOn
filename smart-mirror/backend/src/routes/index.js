import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { createCatalogueController, listProductsQuery, productParams } from '../controllers/catalogueController.js';
import { createSystemController } from '../controllers/systemController.js';

export function createApiRouter({ config, productRepository }) {
  const router = Router();
  const catalogue = createCatalogueController(productRepository);
  const system = createSystemController(config);

  router.get('/health', system.health);
  router.get('/config', system.publicConfig);

  router.get('/categories', catalogue.listCategories);
  router.get('/products', validate(listProductsQuery, 'query'), catalogue.listProducts);
  router.get('/products/:id', validate(productParams, 'params'), catalogue.getProduct);

  return router;
}
