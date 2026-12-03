export const createSystemController = (config) => ({
  health: (_req, res) => {
    res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()), timestamp: new Date().toISOString() });
  },

  /** Public, non-secret runtime config the kiosk UI needs at startup. */
  publicConfig: (_req, res) => {
    res.json({
      storeName: config.storeName,
      tryOn: {
        engine: 'local-3d',
        configured: true,
        offline: true,
      },
      privacy: {
        recordsVideo: false,
        storesCustomerData: false,
        cloudProcessing: false,
        notice:
          'All camera processing, pose tracking, segmentation and 3D garment rendering run locally on this mirror. Nothing is recorded, saved or uploaded.',
      },
    });
  },
});
