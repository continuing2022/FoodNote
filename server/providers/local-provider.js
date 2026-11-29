function createLocalProvider() {
  return {
    name: 'local-poc',
    async moderateImage() {
      return { safe: true }
    },
    async stylize({ originalAsset }) {
      return { buffer: Buffer.from(originalAsset.buffer), mimeType: originalAsset.mimeType }
    }
  }
}

module.exports = { createLocalProvider }
