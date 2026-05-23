// miniprogram/pages/index/index.js
Page({
  data: {
    // 准备工作：请在本地创建一个 images 文件夹，放入你的村庄卫星图，或替换为云存储URL
    mapUrl: '/images/village_map.jpg', 
    
    // 缩放相关控制
    minScale: 0.1,    // 初始给个较小值，等图片加载完毕后会精确覆盖
    maxScale: 4.0,    // 最大允许放大4倍，可根据你的卫星图清晰度调整
    scaleValue: 1.0,  // 控制当前的缩放值
    currentScale: 1.0,// 实时记录当前的真实缩放比
    
    // 视图与图片尺寸
    imgWidth: 0,
    imgHeight: 0,
    windowWidth: 0,
    windowHeight: 0,

    // 用户定位相关变量
    isUserInMap: false,
    userMapX: 0,
    userMapY: 0
  },

  onLoad() {
    // 1. 获取用户手机屏幕的真实尺寸
    const sysInfo = wx.getSystemInfoSync();
    this.setData({
      windowWidth: sysInfo.windowWidth,
      windowHeight: sysInfo.windowHeight
    });

    // 2. 触发定位权限请求并获取坐标
    this.getUserLocation();
  },

  // 获取用户真实位置并转化为地图上的坐标
  getUserLocation() {
    wx.getLocation({
      type: 'gcj02', // 腾讯地图和微信官方使用的国测局坐标系
      success: (res) => {
        const { latitude, longitude } = res;
        console.log(`📍 成功获取设备实际GPS: 经度 ${longitude}, 纬度 ${latitude}`);

        // 【算法核心提示】
        // 拿到的 latitude 和 longitude 是真实的地理经纬度。
        // 如果你的大图（village_map.jpg）是一个标准测绘切图，你需要根据地图左上角和右下角的经纬度，
        // 等比线性换算出这个经纬度在你的 imgWidth 和 imgHeight 上对应的像素位置 (X, Y)。
        // 下面假设一个测试用的像素中心点（你可以根据你村庄地图的经纬度范围写一个换算公式）：
        
        // 示例：暂时把用户放在地图的中心偏下一点进行测试展示
        setTimeout(() => {
          if (this.data.imgWidth > 0) {
            this.setData({
              isUserInMap: true,
              userMapX: this.data.imgWidth * 0.5, 
              userMapY: this.data.imgHeight * 0.6 
            });
          }
        }, 1000);
      },
      fail: (err) => {
        console.error("❌ 获取定位失败，请检查是否拒绝了权限或未开启手机GPS:", err);
        wx.showToast({
          title: '定位获取失败',
          icon: 'none'
        });
      }
    });
  },

  // 3. 监听地图加载完成，计算防露白的极限缩放比例
  onMapLoad(e) {
    const { width, height } = e.detail; 
    const { windowWidth, windowHeight } = this.data;

    const calculatedMinScale = Math.max(windowWidth / width, windowHeight / height);

    this.setData({
      imgWidth: width,
      imgHeight: height,
      minScale: calculatedMinScale,
      scaleValue: calculatedMinScale, // 首次进入时，自动缩小到全屏可纵览村庄的视角
      currentScale: calculatedMinScale
    });

    console.log(`🗺️ 地图加载完毕! 原始尺寸: ${width}x${height}`);
    console.log(`📐 计算得出的防露白最小缩放比例: ${calculatedMinScale}`);
  },

  // 4. 监听双指缩放操作
  onScale(e) {
    this.setData({
      currentScale: e.detail.scale
    });
  }
});// 初始化数据库引用
wx.cloud.init({ env: '你的云环境ID' }); // 请确保在 app.js 或这里进行了初始化
const db = wx.cloud.database();

Page({
  data: {
    // ... 保留前面的 mapX, mapY, currentScale 等属性 ...

    markerList: [], // 从数据库拉取的标记列表

    // 弹窗状态
    showAddModal: false,
    showDetailModal: false,
    isSubmitting: false,

    // 新标记的临时表单数据
    newMarker: {
      mapX: 0,
      mapY: 0,
      type: 'tree',
      tempPhotoPath: '',
      code: '',
      message: ''
    },
    
    currentDetail: null // 当前正在查看的标记详情
  },

  onLoad() {
    // ... 原有初始化系统信息代码 ...
    this.startLocationTracking();
    this.fetchMarkers(); // 初始化拉取全局档案
  },

  // ================= 1. 拉取并渲染数据 =================
  async fetchMarkers() {
    try {
      const res = await db.collection('markers').get();
      this.setData({ markerList: res.data });
      console.log('📂 成功载入村庄数字档案:', res.data);
    } catch (err) {
      console.error('拉取标记失败', err);
      wx.showToast({ title: '加载标记失败', icon: 'none' });
    }
  },

  // ================= 2. 交互逻辑：长按唤起录入弹窗 =================
  onMapLongPress(e) {
    const pageX = e.changedTouches[0].pageX;
    const pageY = e.changedTouches[0].pageY;
    const { currentX, currentY, currentScale, imgWidth, imgHeight } = this.data;
    
    // (复用第二步的算法计算 mapClickX 和 mapClickY)
    const scaledWidth = imgWidth * currentScale;
    const scaledHeight = imgHeight * currentScale;
    const centerX = currentX + imgWidth / 2;
    const centerY = currentY + imgHeight / 2;
    const scaledTopLeftX = centerX - scaledWidth / 2;
    const scaledTopLeftY = centerY - scaledHeight / 2;
    
    const mapClickX = (pageX - scaledTopLeftX) / currentScale;
    const mapClickY = (pageY - scaledTopLeftY) / currentScale;

    // 唤起弹窗，并记录坐标
    this.setData({
      showAddModal: true,
      'newMarker.mapX': mapClickX,
      'newMarker.mapY': mapClickY,
      'newMarker.type': 'tree',
      'newMarker.tempPhotoPath': '',
      'newMarker.code': '',
      'newMarker.message': ''
    });
  },

  // --- 表单输入绑定 ---
  onTypeChange(e) { this.setData({ 'newMarker.type': e.detail.value }); },
  onCodeInput(e) { this.setData({ 'newMarker.code': e.detail.value }); },
  onMessageInput(e) { this.setData({ 'newMarker.message': e.detail.value }); },
  closeAddModal() { this.setData({ showAddModal: false }); },

  // --- 选择照片 ---
  async onChoosePhoto() {
    try {
      const res = await wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
      });
      this.setData({ 'newMarker.tempPhotoPath': res.tempFiles[0].tempFilePath });
    } catch (err) {
      console.log('用户取消选择图片');
    }
  },

  // ================= 3. 核心异步：上传图片与写入数据库 =================
  async submitNewMarker() {
    const { tempPhotoPath, mapX, mapY, type, code, message } = this.data.newMarker;
    
    if (!tempPhotoPath) {
      return wx.showToast({ title: '请拍摄或上传保护牌照片', icon: 'none' });
    }

    this.setData({ isSubmitting: true });
    wx.showLoading({ title: '正在归档...' });

    try {
      // 1. 先将图片上传至云存储 (使用时间戳生成唯一文件名)
      const cloudPath = `village_markers/${Date.now()}_${Math.floor(Math.random()*1000)}.jpg`;
      const uploadRes = await wx.cloud.uploadFile({
        cloudPath: cloudPath,
        filePath: tempPhotoPath,
      });

      const photoCloudId = uploadRes.fileID;

      // 2. 将包含 fileID 和坐标的完整记录写入数据库
      const dbRes = await db.collection('markers').add({
        data: {
          type: type,
          mapX: mapX,
          mapY: mapY,
          photoUrl: photoCloudId,
          code: code,
          message: message,
          createTime: db.serverDate() // 记录服务器时间
        }
      });

      wx.hideLoading();
      wx.showToast({ title: '归档成功', icon: 'success' });
      
      // 3. 关闭弹窗并重新拉取最新数据，刷新地图上的点
      this.setData({ showAddModal: false, isSubmitting: false });
      this.fetchMarkers();

    } catch (err) {
      console.error('上传归档失败:', err);
      wx.hideLoading();
      wx.showToast({ title: '归档失败，请重试', icon: 'none' });
      this.setData({ isSubmitting: false });
    }
  },

  // ================= 4. 查看详情 =================
  onMarkerClick(e) {
    const markerData = e.currentTarget.dataset.marker;
    this.setData({
      currentDetail: markerData,
      showDetailModal: true
    });
  },
  closeDetailModal() {
    this.setData({ showDetailModal: false });
  },
  previewImage(e) {
    const url = e.currentTarget.dataset.url;
    wx.previewImage({ urls: [url] });
  }
});