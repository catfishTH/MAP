// 初始化数据库引用(云环境初始化已在 app.js 完成)
const db = wx.cloud.database();

// 村庄的地理边界常量
const MAP_BOUNDS = {
  TL: { lat: 26.777778, lon: 119.065000 },
  BR: { lat: 26.772222, lon: 119.074028 }
};

// GPS 系统性偏差补偿常量 (实测得出)
const GPS_OFFSET = {
  lat: 0.000236, // 纬度补偿：+0.85秒
  lon: 0.000497  // 经度补偿：+1.79秒
};

Page({
  data: {
    // 地图相关
    mapUrl: '/images/village_map.jpg',
    minScale: 0.1,
    maxScale: 4.0,
    scaleValue: 1.0,
    currentScale: 1.0,
    imgWidth: 0,
    imgHeight: 0,
    windowWidth: 0,
    windowHeight: 0,

    // 用户定位相关
    isUserInMap: false,
    userMapX: 0,
    userMapY: 0,
    userLat: 0,
    userLon: 0,

    // 动态交互追踪（拖拽偏移量）
    currentX: 0,
    currentY: 0,

    // 标记列表
    markerList: [],

    // 弹窗状态
    showAddModal: false,
    showDetailModal: false,
    isSubmitting: false,

    // 新标记临时表单数据
    newMarker: {
      mapX: 0,
      mapY: 0,
      type: 'tree',
      tempPhotoPath: '',
      code: '',
      message: ''
    },

    currentDetail: null,

    // 回音与追加留言
    showEchoModal: false,
    echoMessage: '',
    appendMessage: '',
    isAppending: false,

    // 卷首语
    showGuideModal: false,

    // 实时空间感知
    nearMarker: null,
    showReconnectBtn: false, // 显式控制续缘按钮的显隐
    locationTimer: null, // 轮询定位定时器句柄
  },

  onLoad() {
    // 固定 this 引用，确保开启和关闭监听时使用的是同一个内存地址
    this.boundLocationChange = this.handleLocationChange.bind(this);
    const sysInfo = wx.getSystemInfoSync();
    this.setData({
      windowWidth: sysInfo.windowWidth,
      windowHeight: sysInfo.windowHeight
    });
    // 核心修复：在此处展开卷首语，确保只在每次冷/热启动完全重新加载页面时弹出
    this.setData({ showGuideModal: true });
    // 初始化获取村庄数字档案
    this.fetchMarkers();
  },

  onShow() {
    // 展卷时：先立刻执行一次探测，避免让用户干等3秒
    this.checkNearbyMarkers();
    // 开启 3000ms (3秒) 一次的轮询
    const timer = setInterval(() => {
      this.checkNearbyMarkers();
    }, 3000);
    this.setData({ locationTimer: timer });
  },

  onHide() {
    // 合卷进入后台时：必须销毁定时器，防止严重耗电与内存泄漏
    if (this.data.locationTimer) {
      clearInterval(this.data.locationTimer);
      this.setData({ locationTimer: null });
      console.log('⏸️ 页面隐藏，定位轮询已暂歇');
    }
  },

  onUnload() {
    // 页面卸载时：必须彻底清理定时器
    if (this.data.locationTimer) {
      clearInterval(this.data.locationTimer);
    }
  },

  // 坐标补偿函数：修正真实 GPS 与地图图片的固定偏差
  applyLocationOffset(realLat, realLon) {
    return {
      lat: realLat - GPS_OFFSET.lat,
      lon: realLon - GPS_OFFSET.lon
    };
  },

  // 核心轮询函数：获取定位并探测周围风物
  checkNearbyMarkers() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        const { latitude, longitude } = res;

        // 1. 偏差补偿与基础映射更新
        const correctedPos = this.applyLocationOffset ? this.applyLocationOffset(latitude, longitude) : { lat: latitude, lon: longitude };
        const currentLat = parseFloat(correctedPos.lat);
        const currentLon = parseFloat(correctedPos.lon);

        this.setData({ userLat: currentLat, userLon: currentLon });
        this.convertLocationToMapXY(currentLat, currentLon);

        // 2. 测距与探针
        const markers = this.data.markerList;
        if (!markers || markers.length === 0) return;

        let foundNearMarker = null;
        let minDistance = 50;

        for (let i = 0; i < markers.length; i++) {
          let item = markers[i];
          if (item.lat !== undefined && item.lon !== undefined) {
            let mLat = parseFloat(item.lat);
            let mLon = parseFloat(item.lon);
            let distance = this.getDistance(currentLat, currentLon, mLat, mLon);

            console.log(`[轮询定位中] 距离最近标记 ${item._id}: ${distance.toFixed(2)} 米`);

            if (distance < minDistance) {
              minDistance = distance;
              foundNearMarker = item;
              break;
            }
          }
        }

        // 3. 状态更新（续缘按钮显隐）
        if (foundNearMarker) {
          this.setData({ showReconnectBtn: true, nearMarker: foundNearMarker });
        } else {
          this.setData({ showReconnectBtn: false, nearMarker: null });
        }
      },
      fail: (err) => {
        console.error('[轮询定位失败] 无法获取当前位置', err);
      }
    });
  },

  // 将真实 GPS 经纬度映射到图片的像素坐标
  convertLocationToMapXY(lat, lon) {
    const { TL, BR } = MAP_BOUNDS;
    if (lat > TL.lat || lat < BR.lat || lon < TL.lon || lon > BR.lon) {
      if (this.data.isUserInMap) {
        this.setData({ isUserInMap: false });
      }
      return;
    }
    const percentX = (lon - TL.lon) / (BR.lon - TL.lon);
    const percentY = (TL.lat - lat) / (TL.lat - BR.lat);
    const pixelX = percentX * this.data.imgWidth;
    const pixelY = percentY * this.data.imgHeight;
    this.setData({ isUserInMap: true, userMapX: pixelX, userMapY: pixelY });
  },

  // 核心算法：哈弗辛 (Haversine) 球面距离计算
  // 强制要求：返回单位必须是"米 (meters)"
  getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // 地球半径，6371000米
    const toRad = Math.PI / 180;
    const phi1 = lat1 * toRad;
    const phi2 = lat2 * toRad;
    const deltaPhi = (lat2 - lat1) * toRad;
    const deltaLambda = (lon2 - lon1) * toRad;

    const a = Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
              Math.cos(phi1) * Math.cos(phi2) *
              Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // 返回结果已转化为米
  },

  // 地图图片加载完成
  onMapLoad(e) {
    const { width, height } = e.detail;
    const { windowWidth, windowHeight } = this.data;
    const calculatedMinScale = Math.max(windowWidth / width, windowHeight / height);
    this.setData({
      imgWidth: width,
      imgHeight: height,
      minScale: calculatedMinScale,
      scaleValue: calculatedMinScale,
      currentScale: calculatedMinScale
    });
    console.log(`🗺️ 地图加载完毕! 原始尺寸: ${width}x${height}`);
  },

  // 记录实时拖拽偏移量
  onChange(e) {
    if (e.detail.source === 'touch') {
      this.setData({ currentX: e.detail.x, currentY: e.detail.y });
    }
  },

  // 缩放事件
  onScale(e) {
    this.setData({ currentScale: e.detail.scale });
  },
 // ===== 点击"📍在此处打卡"按钮 =====
 onCheckInBtnClick() {
  if (!this.data.isUserInMap) {
    return wx.showToast({ title: '需脚踏实地，方可结缘此地', icon: 'none' });
  }
  this.setData({
    showAddModal: true,
    'newMarker.type': 'tree',
    'newMarker.tempPhotoPath': '',
    'newMarker.code': '',
    'newMarker.message': '',
    'newMarker.mapX': this.data.userMapX,
    'newMarker.mapY': this.data.userMapY
  });
},
  // ===== 拉取标记列表 =====
  async fetchMarkers() {
    try {
      const res = await db.collection('markers').get();
      this.setData({ markerList: res.data });
      console.log('📂 成功载入村庄数字档案:', res.data);
    } catch (err) {
      console.error('拉取标记失败', err);
    }
  },

  // ===== 拉取标记列表 =====
  onTypeChange(e) { this.setData({ 'newMarker.type': e.detail.value }); },
  onCodeInput(e) { this.setData({ 'newMarker.code': e.detail.value }); },
  onMessageInput(e) { this.setData({ 'newMarker.message': e.detail.value }); },
  closeAddModal() { this.setData({ showAddModal: false }); },
  closeDetailModal() { this.setData({ showDetailModal: false }); },

  // 选择照片
  async onChoosePhoto() {
    try {
      const res = await wx.chooseMedia({
        count: 1, mediaType: ['image'], sourceType: ['album', 'camera'],
      });
      this.setData({ 'newMarker.tempPhotoPath': res.tempFiles[0].tempFilePath });
    } catch (err) {
      console.log('用户取消选择图片');
    }
  },

  // ===== 提交新标记（结缘归档） =====
  async submitNewMarker() {
    const { tempPhotoPath, mapX, mapY, type, code, message } = this.data.newMarker;

    // 前置校验：必须有现场照片
    if (!tempPhotoPath) {
      return wx.showToast({ title: '请先拍摄实地照片，以此为凭', icon: 'none' });
    }

    this.setData({ isSubmitting: true });
    wx.showLoading({ title: '正在结缘此地...', mask: true });

    let photoCloudId = null;

    try {
      // 步骤 1：上传图片至云存储
      const cloudPath = `village_markers/${Date.now()}_${Math.floor(Math.random() * 1000)}.jpg`;
      console.log('📤 [步骤1] 开始上传图片:', cloudPath);
      const uploadRes = await wx.cloud.uploadFile({ cloudPath, filePath: tempPhotoPath });
      photoCloudId = uploadRes.fileID;
      console.log('✅ [步骤1] 图片上传成功，fileID:', photoCloudId);
    } catch (uploadErr) {
      console.error('❌ [步骤1] 图片上传失败:', uploadErr);
      wx.hideLoading();
      this.setData({ isSubmitting: false });
      wx.showToast({ title: '图片上传失败，请检查网络后重试', icon: 'none' });
      return;
    }

    try {
      // 步骤 2：写入数据库
      console.log('📝 [步骤2] 开始写入 markers 集合');
      await db.collection('markers').add({
        data: {
          type,
          mapX,
          mapY,
          photoUrl: photoCloudId,
          code,
          message,
          createTime: db.serverDate()
        }
      });
      console.log('✅ [步骤2] 数据库写入成功');
    } catch (dbErr) {
      console.error('❌ [步骤2] 数据库写入失败:', dbErr);
      wx.hideLoading();
      this.setData({ isSubmitting: false });
      wx.showToast({ title: '数据保存失败，请检查云数据库权限', icon: 'none', duration: 2500 });
      return;
    }

    // 全部成功
    // 暂存本次输入的文本用于回音排重
    const currentNewText = this.data.newMarker.message;

    wx.hideLoading();
    wx.showToast({ title: '已结缘此地，档案永存', icon: 'success', duration: 2000 });
    this.setData({ showAddModal: false, isSubmitting: false });
    this.fetchMarkers();

    // 核心修改：将当前文本作为参数传入，防止即时复读
    setTimeout(() => {
      this.getEchoMessage(currentNewText);
    }, 800);
  },

  // 点击"续缘"：唤起"风物留白"极简记录卡
  onReconnect() {
    const { nearMarker } = this.data;
    if (nearMarker) {
      this.setData({
        currentDetail: nearMarker,
        showDetailModal: true
      });
    }
  },

  // ===== 第四步：土地回音与追加留言 =====

  // 获取"土地的回音" (已重构：取消openid限制，引入刚提交文本严格排重)
  async getEchoMessage(excludeText = '') {
    const _ = db.command;
    try {
      // 1. 云端随机拉取 1 条带有留言的数据
      // 核心修改：废除了 _openid: _.neq('{OPENID}') 过滤，允许时空交错的自我对话
      const res = await db.collection('markers').aggregate()
        .match({
          message: _.and(_.exists(true), _.neq(''))
        })
        .sample({ size: 1 })
        .end();

      // 契合风物志语境的默认/重合兜底文案
      let echoText = '风拂过耆木，你的心音已没入尘土...';

      if (res.list && res.list.length > 0) {
        const rawMessage = res.list[0].message;

        // 2. 文本序列化与拆分
        let messagesArray = Array.isArray(rawMessage) ? rawMessage : rawMessage.split('\n\n');

        // 3. 正则清洗，抹去历史遗留标签
        let cleanMessages = messagesArray.map(msg => {
          return msg.replace(/\[.*?\][：:]?\s*/g, '').trim();
        }).filter(msg => msg.length > 0);

        // 4. 核心拦截：从待选池中严格剔除与本次刚刚输入的完全一致的文本
        if (excludeText && excludeText.trim()) {
          cleanMessages = cleanMessages.filter(msg => msg !== excludeText.trim());
        }

        // 5. 二次抽盲盒
        if (cleanMessages.length > 0) {
          const randomIndex = Math.floor(Math.random() * cleanMessages.length);
          echoText = cleanMessages[randomIndex];
        }
      }

      // 6. 展现纯净回音
      this.setData({
        echoMessage: echoText,
        showEchoModal: true
      });

    } catch (err) {
      console.error('获取回音失败:', err);
      this.setData({
        echoMessage: '风拂过耆木，你的心音已没入尘土...',
        showEchoModal: true
      });
    }
  },

  onAppendMessageInput(e) { this.setData({ appendMessage: e.detail.value }); },

  async submitAppendMessage() {
    const { appendMessage, currentDetail } = this.data;
    if (!appendMessage.trim()) return wx.showToast({ title: '总得留点什么吧...', icon: 'none' });
    this.setData({ isAppending: true });
    wx.showLoading({ title: '正在铭刻...' });
    try {
      const updatedMessage = currentDetail.message ? currentDetail.message + '\n\n[后人足迹]: ' + appendMessage : '[后人足迹]: ' + appendMessage;
      await db.collection('markers').doc(currentDetail._id).update({ data: { message: updatedMessage } });

      // 暂存本次追加的文本用于回音排重
      const currentNewText = this.data.appendMessage;

      wx.hideLoading();
      this.setData({ isAppending: false, appendMessage: '', showDetailModal: false });
      this.fetchMarkers();

      // 核心修改：将当前文本作为参数传入，防止即时复读
      setTimeout(() => {
        this.getEchoMessage(currentNewText);
      }, 800);
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '铭刻失败', icon: 'none' });
      this.setData({ isAppending: false });
    }
  },

  closeEchoModal() { this.setData({ showEchoModal: false }); },

  // 卷首语：展卷入图
  closeGuide() {
    this.setData({ showGuideModal: false });
  },
});
