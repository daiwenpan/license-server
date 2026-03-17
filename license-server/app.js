const express = require('express');
const { AlipaySdk, AlipayFormData } = require('alipay-sdk');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

process.env.NODE_OPTIONS = '--openssl-legacy-provider';
const { initDatabase, orderDb, licenseDb } = require('./database');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

let config;
try {
  config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
} catch (e) {
  console.error('配置文件加载失败，请检查config.json文件');
  process.exit(1);
}

const paymentMode = config.payment?.mode || 'free';
const isAlipayMode = paymentMode === 'alipay';

let alipaySdk;
if (isAlipayMode) {
  alipaySdk = new AlipaySdk({
    appId: config.alipay.appId,
    privateKey: config.alipay.privateKey,
    alipayPublicKey: config.alipay.alipayPublicKey,
  });
}

function generateLicense(mCode) {
  try {
    const sign = crypto.createSign('SHA256');
    sign.update(mCode.toUpperCase().trim());
    sign.end();
    const hSig = sign.sign(config.rsa.privateKey, 'base64');
    return hSig;
  } catch (e) {
    console.error('授权码生成失败:', e);
    return null;
  }
}

function getModeDisplay() {
  const mode = paymentMode;
  const modes = config.payment?.modes || { free: '免费模式', alipay: '支付宝模式' };
  return modes[mode] || mode;
}

console.log(`支付模式: ${getModeDisplay()}`);

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.post('/api/create-payment', async (req, res) => {
  try {
    const { machineCode } = req.body;
    
    if (!machineCode || machineCode.trim().length === 0) {
      return res.status(400).json({ success: false, message: '请输入机器码' });
    }

    const mCode = machineCode.trim().toUpperCase();

    if (!isAlipayMode) {
      const existingLicense = licenseDb.findByMachineCode(mCode);
      if (existingLicense) {
        return res.json({
          success: true,
          mode: 'free',
          license: existingLicense.license_key,
          message: '授权码已存在'
        });
      }

      const license = generateLicense(mCode);
      if (license) {
        const orderId = uuidv4();
        licenseDb.create(mCode, license, orderId);
        
        return res.json({
          success: true,
          mode: 'free',
          license: license,
          message: '授权码生成成功'
        });
      } else {
        return res.status(500).json({ success: false, message: '授权码生成失败' });
      }
    }

    const orderId = uuidv4();
    
    const formData = new AlipayFormData();
    formData.setMethod('get');
    formData.addField('returnUrl', config.alipay.returnUrl);
    formData.addField('bizContent', {
      outTradeNo: orderId,
      productCode: config.alipay.productCode,
      totalAmount: config.alipay.totalAmount,
      subject: config.alipay.productName,
      body: `机器码: ${mCode}`,
      timeoutExpress: '30m',
      qrcodeType: 'qrcode'
    });

    const result = await alipaySdk.exec(
      'alipay.trade.page.pay',
      {},
      { formData }
    );

    orderDb.create(orderId, mCode, config.alipay.totalAmount);

    res.json({
      success: true,
      mode: 'alipay',
      orderId: orderId,
      paymentUrl: result
    });

  } catch (error) {
    console.error('创建支付订单失败:', error);
    res.status(500).json({ success: false, message: '支付订单创建失败' });
  }
});

app.get('/payment/success', (req, res) => {
  const { out_trade_no } = req.query;
  const record = orderDb.findByOrderId(out_trade_no);
  
  if (record && record.status === 'PAID') {
    const licenseRecord = licenseDb.findByMachineCode(record.machine_code);
    
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>支付成功 - 烫房授权码</title>
        <style>
          body { font-family: sans-serif; padding: 50px; text-align: center; background: #f0f2f5; }
          .box { background: white; padding: 30px; border-radius: 10px; display: inline-block; box-shadow: 0 2px 10px rgba(0,0,0,0.1); max-width: 600px; }
          h2 { color: #52c41a; }
          .license { word-break: break-all; background: #f6ffed; padding: 15px; border: 1px solid #b7eb8f; margin: 20px 0; font-family: monospace; color: #52c41a; }
          button { padding: 10px 20px; background: #1890ff; color: white; border: none; border-radius: 4px; cursor: pointer; margin: 5px; }
          .machine-code { color: #666; margin: 10px 0; }
        </style>
      </head>
      <body>
        <div class="box">
          <h2>✓ 支付成功</h2>
          <p class="machine-code">机器码: ${record.machine_code}</p>
          <p>您的授权码：</p>
          <div class="license">${licenseRecord?.license_key || '生成失败，请联系管理员'}</div>
          <button onclick="copyLicense()">复制授权码</button>
          <button onclick="window.location.href='/'">返回</button>
        </div>
        <script>
          function copyLicense() {
            navigator.clipboard.writeText('${licenseRecord?.license_key || ''}');
            alert('授权码已复制到剪贴板');
          }
        </script>
      </body>
      </html>
    `);
  } else {
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <title>查询订单 - 烫房授权码</title>
        <style>
          body { font-family: sans-serif; padding: 50px; text-align: center; background: #f0f2f5; }
          .box { background: white; padding: 30px; border-radius: 10px; display: inline-block; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
          h2 { color: #faad14; }
        </style>
      </head>
      <body>
        <div class="box">
          <h2>订单查询中...</h2>
          <p>正在查询您的订单状态</p>
        </div>
      </body>
      </html>
    `);
  }
});

app.post('/alipay/notify', async (req, res) => {
  if (!isAlipayMode) {
    return res.send('success');
  }

  const { out_trade_no, trade_status, trade_no } = req.body;
  
  console.log('收到支付宝回调:', { out_trade_no, trade_status, trade_no });

  if (trade_status === 'TRADE_SUCCESS' || trade_status === 'TRADE_FINISHED') {
    const record = orderDb.findByOrderId(out_trade_no);
    if (record && record.status === 'PENDING') {
      const license = generateLicense(record.machine_code);
      if (license) {
        licenseDb.create(record.machine_code, license, out_trade_no);
        orderDb.updateStatus(out_trade_no, 'PAID', trade_no);
        console.log(`订单 ${out_trade_no} 支付成功，授权码已生成`);
      }
    }
  }

  res.send('success');
});

app.get('/api/check-payment', (req, res) => {
  const { orderId } = req.query;
  
  if (!isAlipayMode) {
    return res.json({ success: false, message: '当前为免费模式' });
  }

  const record = orderDb.findByOrderId(orderId);
  
  if (!record) {
    return res.json({ success: false, status: 'NOT_FOUND' });
  }

  let license = null;
  if (record.status === 'PAID') {
    const licenseRecord = licenseDb.findByMachineCode(record.machine_code);
    license = licenseRecord?.license_key || null;
  }

  res.json({
    success: true,
    status: record.status,
    machineCode: record.machine_code,
    license: license
  });
});

app.get('/api/query-license', (req, res) => {
  const { machineCode } = req.query;
  
  if (!machineCode) {
    return res.status(400).json({ success: false, message: '请提供机器码' });
  }

  const record = licenseDb.findByMachineCode(machineCode.toUpperCase().trim());
  
  if (record) {
    res.json({
      success: true,
      license: record.license_key,
      generatedAt: record.created_at
    });
  } else {
    res.json({ success: false, message: '未找到授权码' });
  }
});

app.get('/api/orders', (req, res) => {
  if (!isAlipayMode) {
    return res.json({ success: false, message: '当前为免费模式，无需订单' });
  }
  const orders = orderDb.findAll();
  res.json({ success: true, data: orders });
});

app.get('/api/licenses', (req, res) => {
  const licenses = licenseDb.findAll();
  res.json({ success: true, data: licenses });
});

app.get('/api/config', (req, res) => {
  res.json({
    success: true,
    mode: paymentMode,
    modeName: getModeDisplay()
  });
});

const PORT = config.server.port || 3000;
const HOST = config.server.host || '127.0.0.1';

async function startServer() {
  await initDatabase();
  
  app.listen(PORT, HOST, () => {
    console.log(`授权码服务器已启动: http://${HOST}:${PORT}`);
    console.log(`当前模式: ${getModeDisplay()}`);
    console.log('请确保已正确配置 config.json 文件');
    console.log('数据库已初始化: data/license.db');
  });
}

startServer();
