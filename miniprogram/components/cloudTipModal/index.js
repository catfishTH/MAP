// 村庄的地理边界常量
const MAP_BOUNDS = {
  TL: { lat: 26.777778, lon: 119.065000 }, // 左上角
  BR: { lat: 26.772222, lon: 119.074028 }  // 右下角
};

Page({
  data: {// === 第三步新增状态 ===
    userLat: 0, // 保存用户的真实纬度（用于计算真实物理距离）
    userLon: 0, // 保存用户的真实经度
    markerList: [], // 云端拉取的打卡标记
    showAddModal: false,
    showDetailModal: false,
    isSubmitting: false,
    newMarker: { type: 'tree', tempPhotoPath: '', code: '', message: '' },
    currentDetail: null,
    // ... 保留第1步原有的 data 字段 ...
    // === 第四步新增状态 ===
    showEchoModal: false, // 控制回音弹窗的显隐
    echoMessage: '',      // 存放随机抽取的留言
    appendMessage: '',    // 双向绑定追加留言的文本框
    isAppending: false,   // 追加留言按钮的 loading 状态
    // 定位相关数据
    isUserInMap: false, // 用户是否在村庄范围内
    userMapX: 0,        // 用户在图片上的相对 X 像素坐标
    userMapY: 0,        // 用户在图片上的相对 Y 像素坐标
    
    // 动态交互追踪
    currentX: 0,        // 记录 movable-view 当前实时的 X 偏移量
    currentY: 0         // 记录 movable-view 当前实时的 Y 偏移量
  },

  onLoad() {
    // ... 第1步的 onLoad 代码 ...
    
    // 尝试获取位置权限并启动追踪
    this.startLocationTracking();
  },

  // --- 第1步的原有方法 (onMapLoad, onScale) 保持不变，但 onMapLoad 中需要补充更新 currentX 和 currentY ---
  onMapLoad() {
    // ... 原有逻辑 ...
    this.setData({
      imgWidth: width, imgHeight: height, mapX: initX, mapY: initY,
      minScale: calculatedMinScale, scaleValue: calculatedMinScale, currentScale: calculatedMinScale,
      currentX: initX, currentY: initY // 新增：初始化记录偏移量
    });
  },

  // 记录实时拖拽的偏移量（反向计算点击坐标时必须用到）
  onChange(e) {
    if (e.detail.source === 'touch') {
      this.setData({
        currentX: e.detail.x,
        currentY: e.detail.y
      });
    }
  },

  onScale(e) {
    this.setData({ currentScale: e.detail.scale });
  },

  // ================= 核心：坐标系算法 =================

  startLocationTracking() {
    wx.authorize({
      scope: 'scope.userLocation',
      success: () => {
        // 使用 wgs84。如果你的卫星图来自腾讯地图/高德，请改成 'gcj02'
        wx.startLocationUpdate({
          type: 'wgs84',
          success: () => {
            console.log("📍 开始实时定位追踪...");
            wx.onLocationChange(this.handleLocationChange);
          }
        });
      },
      fail: () => {
        wx.showModal({
          title: '需要定位权限',
          content: '请授权地理位置，以在专属地图上显示您的位置。',
          showCancel: false
        });
      }
    });
  },

  handleLocationChange(res) {
    const { latitude, longitude } = res;
    // 新增：把真实的经纬度存在 data 里，供计算物理距离使用
    this.setData({ userLat: latitude, userLon: longitude }); 
    this.convertLocationToMapXY(latitude, longitude);
  },

  // 算法1：将真实 GPS 经纬度映射到图片的像素坐标上
  convertLocationToMapXY(lat, lon) {
    const { TL, BR } = MAP_BOUNDS;

    // 边界检测：因为北纬往下变小，东经往右变大
    if (lat > TL.lat || lat < BR.lat || lon < TL.lon || lon > BR.lon) {
      if (this.data.isUserInMap) {
        wx.showToast({ title: '您已离开地图范围', icon: 'none' });
        this.setData({ isUserInMap: false });
      }
      return;
    }

    // 线性插值计算百分比 (0.0 到 1.0)
    const percentX = (lon - TL.lon) / (BR.lon - TL.lon);
    const percentY = (TL.lat - lat) / (TL.lat - BR.lat); // 注意纬度是反向的（上方大下方小）

    // 映射到图片的真实像素
    const pixelX = percentX * this.data.imgWidth;
    const pixelY = percentY * this.data.imgHeight;

    this.setData({
      isUserInMap: true,
      userMapX: pixelX,
      userMapY: pixelY
    });
  },

  // 算法2：反向映射 - 计算长按屏幕时的准确地图坐标（为第3步准备）
  onMapLongPress(e) {
    // 获取屏幕点击处的全局坐标
    const pageX = e.changedTouches[0].pageX;
    const pageY = e.changedTouches[0].pageY;

    const { currentX, currentY, currentScale, imgWidth, imgHeight } = this.data;

    // movable-view 的缩放中心默认是中心点 (50% 50%)
    // 我们需要先计算出缩放后，图片"真实左上角"在屏幕上的物理坐标
    const scaledWidth = imgWidth * currentScale;
    const scaledHeight = imgHeight * currentScale;
    
    // 中心点坐标 = 当前偏移量 + 基础宽高的一半
    const centerX = currentX + imgWidth / 2;
    const centerY = currentY + imgHeight / 2;

    // 缩放后左上角坐标 = 中心点 - 缩放后宽高的一半
    const scaledTopLeftX = centerX - scaledWidth / 2;
    const scaledTopLeftY = centerY - scaledHeight / 2;

    // 最终：计算出在当前地图底图（1倍大小）上的相对像素坐标
    const mapClickX = (pageX - scaledTopLeftX) / currentScale;
    const mapClickY = (pageY - scaledTopLeftY) / currentScale;

    console.log(`🔨 捕获长按事件！准备在此打卡标记...`);
    console.log(`   映射后的内部地图坐标：X=${mapClickX.toFixed(1)}, Y=${mapClickY.toFixed(1)}`);
    
    // 此处可以触发一个 ActionSheet 让用户选择"古树"或"土地神"，这是我们第3步的内容。
    wx.showToast({
      title: '已获取标记坐标',
      icon: 'success'
    });
  }, // ================= 第三步核心逻辑 =================

  // 1. 获取所有档案
  async fetchMarkers() {
    try {
      const res = await db.collection('markers').get();
      this.setData({ markerList: res.data });
    } catch (err) {
      console.error('拉取标记失败', err);
    }
  },

  // 2. 点击"📍在此处打卡"按钮
  onCheckInBtnClick() {
    if (!this.data.isUserInMap) {
      return wx.showToast({ title: '您当前不在村庄范围内，无法打卡', icon: 'none' });
    }
    
    // 直接读取用户的当前定位信息作为新标记的坐标
    this.setData({
      showAddModal: true,
      'newMarker.type': 'tree',
      'newMarker.tempPhotoPath': '',
      'newMarker.code': '',
      'newMarker.message': ''
    });
  },

  // 3. 点击已有标记，进行地理位置围栏距离校验（核心要求）
  onMarkerClick(e) {
    const markerData = e.currentTarget.dataset.marker;
    
    if (!this.data.isUserInMap) {
       return wx.showToast({ title: '您不在村庄内，无法查看', icon: 'none' });
    }

    // 计算当前用户坐标与标记坐标的真实物理距离（单位：米）
    const distance = this.calculateDistance(
      this.data.userLat, this.data.userLon, 
      markerData.lat, markerData.lon
    );

    console.log(`📏 距离此打卡点距离: ${distance.toFixed(2)} 米`);

    // 距离判断阈值设定为 50 米
    if (distance <= 50) {
      this.setData({ currentDetail: markerData, showDetailModal: true });
    } else {
      wx.showToast({ title: '距离太远啦，走近（50米内）才能查看哦', icon: 'none', duration: 2500 });
    }
  },

  // 地理学 Haversine 公式求球面距离（严格测算物理距离）
  calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // 地球半径，单位：米
    const toRad = Math.PI / 180;
    const phi1 = lat1 * toRad;
    const phi2 = lat2 * toRad;
    const deltaPhi = (lat2 - lat1) * toRad;
    const deltaLambda = (lon2 - lon1) * toRad;
    const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
              Math.cos(phi1) * Math.cos(phi2) *
              Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c; 
  },

  // 4. 表单数据绑定与上传逻辑
  onTypeChange(e) { this.setData({ 'newMarker.type': e.detail.value }); },
  onCodeInput(e) { this.setData({ 'newMarker.code': e.detail.value }); },
  onMessageInput(e) { this.setData({ 'newMarker.message': e.detail.value }); },
  closeAddModal() { this.setData({ showAddModal: false }); },
  closeDetailModal() { this.setData({ showDetailModal: false }); },

  async onChoosePhoto() {
    try {
      const res = await wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['camera'] }); // 强制要求相机实拍
      this.setData({ 'newMarker.tempPhotoPath': res.tempFiles[0].tempFilePath });
    } catch (err) {}
  },

  async submitNewMarker() {
    const { tempPhotoPath, type, code, message } = this.data.newMarker;
    if (!tempPhotoPath) return wx.showToast({ title: '请实地拍摄保护牌照片', icon: 'none' });

    this.setData({ isSubmitting: true });
    wx.showLoading({ title: '正在实地归档...' });

    try {
      // 获取用户目前最新的位置
      const currentMapX = this.data.userMapX;
      const currentMapY = this.data.userMapY;
      const currentLat = this.data.userLat;
      const currentLon = this.data.userLon;

      const cloudPath = `village_markers/${Date.now()}_${Math.floor(Math.random()*1000)}.jpg`;
      const uploadRes = await wx.cloud.uploadFile({ cloudPath: cloudPath, filePath: tempPhotoPath });

      // 将真实 lat/lon 一并存入，方便后续距离校验使用
      await db.collection('markers').add({
        data: {
          type: type,
          mapX: currentMapX,
          mapY: currentMapY,
          lat: currentLat,    
          lon: currentLon,    
          photoUrl: uploadRes.fileID,
          code: code,
          message: message,
          createTime: db.serverDate()
        }
      });

      wx.hideLoading();
      wx.showToast({ title: '实地打卡成功', icon: 'success' });
      this.setData({ showAddModal: false, isSubmitting: false });
      this.fetchMarkers();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '归档失败', icon: 'none' });
      this.setData({ isSubmitting: false });
    }
  },

  previewImage(e) {
    wx.previewImage({ urls: [e.currentTarget.dataset.url] });
  },
});