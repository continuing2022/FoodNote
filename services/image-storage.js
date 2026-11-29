function saveSelectedImage(tempFilePath) {
  return new Promise((resolve, reject) => {
    wx.saveFile({
      tempFilePath,
      success: ({ savedFilePath }) => resolve({ imagePath: savedFilePath, imageManaged: true }),
      fail: reject
    })
  })
}

function removeSavedFile(filePath, managed) {
  if (!managed || !filePath) return Promise.resolve(false)
  return new Promise((resolve) => {
    wx.removeSavedFile({
      filePath,
      success: () => resolve(true),
      fail: () => resolve(false)
    })
  })
}

async function removeRecordFiles(record) {
  if (!record) return
  const files = [
    { path: record.imagePath, managed: record.imageManaged },
    { path: record.stylizedImage, managed: record.stylizedImageManaged }
  ]
  const unique = files.filter((file, index) => file.path && files.findIndex((candidate) => candidate.path === file.path) === index)
  await Promise.all(unique.map((file) => removeSavedFile(file.path, file.managed)))
}

async function removeManyRecordFiles(records) {
  if (!Array.isArray(records) || !records.length) return
  await Promise.all(records.map((record) => removeRecordFiles(record)))
}

function downloadRemoteImage(url) {
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.tempFilePath) {
          resolve(res.tempFilePath)
        } else {
          reject(new Error('图片下载失败，请稍后重试'))
        }
      },
      fail: (err) => reject(new Error((err && err.errMsg) || '图片下载失败，请稍后重试'))
    })
  })
}

async function saveImageToAlbum(imageSource) {
  if (!imageSource) throw new Error('暂无可保存的图片')
  const isRemote = /^https?:\/\//i.test(imageSource)
  const filePath = isRemote ? await downloadRemoteImage(imageSource) : imageSource
  return new Promise((resolve, reject) => {
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => resolve(true),
      fail: (err) => {
        const message = String((err && err.errMsg) || '')
        const authDenied = /auth\s*deny|authorize.*fail|permission/i.test(message)
        const error = new Error(authDenied ? '需要相册权限才能保存图片' : '保存失败，请稍后重试')
        error.authDenied = authDenied
        reject(error)
      }
    })
  })
}

module.exports = {
  removeManyRecordFiles,
  removeRecordFiles,
  removeSavedFile,
  saveImageToAlbum,
  saveSelectedImage
}
