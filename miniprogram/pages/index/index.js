Page({
  data: {
    // 准备工作：请在本地创建一个 images 文件夹，放入你的村庄卫星图，或替换为云存储URL
    mapUrl: '/images/village_map.jpg', 
    
    // 缩放相关控制
    minScale: 0.1,    // 初始给个较小值，等图片加载完毕后会精确覆盖
    maxScale: 4.0,    // 最大允许放大4倍，可根据你的卫星图清晰度调整
    scaleValue: 1.0,  // 控制当前的缩放值
    currentScale: 1.0,// 实时记录当前的真实缩放比（为下一步的标记反向缩放做准备）
    
    // 视图与图片尺寸
    imgWidth: 0,
    imgHeight: 0,
    windowWidth: 0,
    windowHeight: 0
  },

  onLoad() {
    // 1. 获取用户手机屏幕的真实尺寸
    const sysInfo = wx.getSystemInfoSync();
    this.setData({
      windowWidth: sysInfo.windowWidth,
      windowHeight: sysInfo.windowHeight
    });
  },

  // 2. 核心：监听地图加载完成，计算防露白的极限缩放比例
  onMapLoad(e) {
    // e.detail 包含图片的真实原始像素尺寸
    const { width, height } = e.detail; 
    const { windowWidth, windowHeight } = this.data;

    // 计算关键逻辑：确保图片缩小到极限时，刚好填满屏幕，绝不露出外部空白
    // 必须取宽比和高比中的“最大值”，这样较短的那边刚好铺满屏幕，较长的那边允许拖动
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

  // 3. 监听双指缩放操作
  onScale(e) {
    // 将当前的缩放比存下来。
    // 非常重要：这不仅是为了现在，更是为了下一阶段“土地神/古树”图标能根据这个值进行反向缩放（保持视觉尺寸不变）！
    this.setData({
      currentScale: e.detail.scale
    });
  }
});