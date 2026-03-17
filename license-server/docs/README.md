# 烫房授权码付费服务器

基于 RSA 签名算法的授权码付费生成服务器，支持支付宝支付和 SQLite 数据库存储。

## 目录结构

```
license-server/
├── config.json          # 配置文件（需自行配置）
├── config.example.json  # 配置示例文件
├── app.js              # 主服务器文件
├── database.js         # 数据库模块
├── package.json        # 项目依赖配置
├── data/
│   └── license.db      # SQLite 数据库（自动创建）
├── public/
│   └── index.html      # 前端页面
└── docs/
    └── README.md       # 本文件
```

## 快速开始

### 1. 安装依赖

```bash
cd license-server
npm install
```

### 2. 配置参数

复制配置示例文件并修改：

```bash
copy config.example.json config.json
```

编辑 `config.json`，填写以下配置：

#### RSA 私钥配置
```json
"rsa": {
  "privateKey": "-----BEGIN PRIVATE KEY-----\n你的RSA私钥内容\n-----END PRIVATE KEY-----"
}
```

#### 支付宝配置（详见下文"支付宝接入指南"）
```json
"alipay": {
  "appId": "你的支付宝应用ID",
  "privateKey": "-----BEGIN RSA PRIVATE KEY-----\n你的支付宝私钥\n-----END RSA PRIVATE KEY-----",
  "alipayPublicKey": "-----BEGIN PUBLIC KEY-----\n支付宝公钥\n-----END PUBLIC KEY-----",
  "notifyUrl": "http://你的域名/alipay/notify",
  "returnUrl": "http://你的域名/payment/success",
  "totalAmount": 1.00
}
```

### 3. 启动服务

```bash
npm start
```

服务默认运行在 `http://0.0.0.0:3000`

## 支付模式配置

系统支持两种支付模式，可通过配置文件一键切换：

### 免费模式（公测阶段）
```json
"payment": {
  "mode": "free"
}
```
- 输入机器码后直接生成授权码
- 无需支付
- 适用于公测或免费发放授权码场景

### 支付宝支付模式
```json
"payment": {
  "mode": "alipay"
}
```
- 输入机器码后跳转到支付宝支付
- 支付完成后自动生成授权码
- 适用于正式收费运营

切换模式只需修改 `config.json` 中的 `payment.mode` 字段，无需重启服务（需要重启生效）。

## 数据库说明

使用 sql.js（纯 JavaScript 实现）存储数据，无需额外编译。

### 数据表结构

#### orders（订单表）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| order_id | TEXT | 订单号（唯一） |
| machine_code | TEXT | 机器码 |
| status | TEXT | 订单状态（PENDING/PAID） |
| total_amount | REAL | 支付金额 |
| trade_no | TEXT | 支付宝交易号 |
| created_at | DATETIME | 创建时间 |
| paid_at | DATETIME | 支付时间 |

#### licenses（授权码表）
| 字段 | 类型 | 说明 |
|------|------|------|
| id | INTEGER | 主键 |
| machine_code | TEXT | 机器码（唯一） |
| license_key | TEXT | 授权码 |
| order_id | TEXT | 关联订单号 |
| created_at | DATETIME | 生成时间 |

### 查看数据

可通过以下 API 接口查看：

```
GET /api/orders     # 查看所有订单
GET /api/licenses   # 查看所有授权码
```

## API 接口

### 1. 创建支付订单

```
POST /api/create-payment
Content-Type: application/json

{
  "machineCode": "机器码"
}
```

### 2. 查询支付状态

```
GET /api/check-payment?orderId=订单ID
```

### 3. 查询授权码

```
GET /api/query-license?machineCode=机器码
```

## 支付宝接入指南

### 步骤1：注册支付宝开放平台账号

1. 访问 [支付宝开放平台](https://open.alipay.com/)
2. 注册企业账号并完成认证
3. 创建应用并获取 AppID

### 步骤2：生成 RSA2 密钥

1. 下载支付宝密钥生成工具：[密钥生成工具](https://opendocs.alipay.com/open/02e7go)
2. 使用工具生成 RSA2(SHA256) 密钥
3. 获取支付宝公钥

### 步骤3：配置应用

1. 在支付宝开放平台配置应用公钥
2. 开启"电脑网站支付"功能
3. 设置回调地址

## 部署注意事项

### 数据安全建议

- 数据库文件 `data/license.db` 会自动创建
- 建议定期备份数据库文件
- 生产环境请配置 HTTPS

### 服务器部署

#### 1. 环境要求
- Node.js 18+
- 建议使用 PM2 进程管理

#### 2. 一键部署脚本

```bash
# 1. 安装依赖
cd license-server
npm install --production

# 2. 使用 PM2 启动
npm install -g pm2
pm2 start app.js --name license-server

# 3. 查看状态
pm2 status

# 4. 设置开机自启
pm2 startup
pm2 save
```

#### 3. Nginx 反向代理（推荐）

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

#### 4. 宝塔面板部署

1. 宝塔安装 Node.js
2. 上传代码到 `/www/wwwroot/your-domain/`
3. 执行 `npm install`
4. 添加站点 → 反向代理 → 指向 3000 端口

#### 5. 定期备份

```bash
# 备份脚本 backup.sh
#!/bin/bash
DATE=$(date +%Y%m%d)
cp /www/wwwroot/your-domain/license-server/data/license.db /backup/license_$DATE.db
# 删除30天前的备份
find /backup -name "license_*.db" -mtime +30 -delete
```

加入定时任务：
```bash
crontab -e
0 3 * * * /path/to/backup.sh
```

#### 6. 端口开放

| 端口 | 用途 |
|------|------|
| 3000 | Node.js 服务 |
| 80/443 | HTTP/HTTPS |

#### 7. 支付宝回调配置

- 确保服务器公网可访问
- 回调地址需 HTTPS
- 阿里云安全组需开放 80/443 端口

## 技术支持

如有问题，请联系开发团队。
