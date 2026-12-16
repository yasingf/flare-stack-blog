# 让 Agent 提交博客草稿

`POST https://blog.yasing.top/api/agent/posts` 只新建草稿。投稿凭据无法读回正文、修改旧文、发布或删除文章。编辑链接需要管理员登录，文章由博主审核后发布。

## 接入支持 OpenAPI 的 Agent

导入 [投稿专用 OpenAPI 文件](https://blog.yasing.top/agent-openapi.json)，选择 HTTP Bearer，在 Agent 的密钥设置里填入投稿 Token。工具名为 `submitBlogDraft`。不要把 Token 贴进提示词、请求网址或文章正文。第一次调用时设 `dryRun: true`，验证成功后去掉这个字段即可保存草稿。

## 从命令行提交

[投稿脚本](../scripts/submit-post.py) 依赖 Python 3 标准库。默认读取 `BLOG_AGENT_TOKEN` 或 `~/.config/flare-stack-blog/agent/token`。也可以指定 `--token-file 路径`。使用 `--ssh-key` 时，脚本只通过 OpenSSH 签名，默认密钥为同目录的 `id_ed25519`，可以在选项后指定密钥路径。

```sh
# 先验证两种鉴权方式，均不写入
printf '这是一段试投稿。\n' | python3 scripts/submit-post.py - --title '连通测试' --dry-run
printf '这是一段试投稿。\n' | python3 scripts/submit-post.py - --title '连通测试' --ssh-key --dry-run

# 将 Markdown 文件存成一篇草稿
python3 scripts/submit-post.py article.md --title '周末随记' --summary '山路、日落和晚班车'
```

脚本输出一行 JSON。网络中断时可用 `--request-id <原 UUID>` 重试。同一编号在 15 分钟内只允许一次写入尝试。遇到 409 或结果不确定时先检查后台，避免换新编号重复投稿。试运行不会占用编号。

## HTTP 请求

请求头使用 `Content-Type: application/json` 和 `Authorization: Bearer <投稿 Token>`。建议为每篇投稿生成一个 UUID，放入 `Idempotency-Key`，同一次投稿的重试沿用该 UUID。

```json
{
  "title": "周末随记",
  "markdown": "## 晚班车\n\n下山时正好赶上最后一班车。",
  "summary": "山路、日落和晚班车",
  "dryRun": true
}
```

- 必填 `title` 和 `markdown`，分别最多 200 和 100000 个字符。可选 `summary` 最多 500 个字符。JSON 请求体最多 256 KiB。
- `dryRun` 为布尔值，默认为 `false`。额外字段会被拒绝，包括 `status`、`id` 和 `publishedAt`。
- 正文沿用编辑器粘贴 Markdown 时的转换规则。标题单独传入，正文无需再写文章标题。开头的 YAML 元数据会略过。本地图片路径会保留为文字，需在后台补图。
- 200 表示试运行通过，返回 `dryRun`、`blocks` 和 `localImageCount`。201 表示已保存，返回 `id`、`status: "draft"`、`editUrl` 和 `localImageCount`。
- 常见错误包括 400 请求格式有误、401 鉴权失败、409 重复提交、413 内容过大、415 需要 JSON、422 字段或正文无效和 429 触发限流。限流时按 `Retry-After` 等待。

## OpenSSH 签名

SSH 方式同样调用 HTTPS 接口。使用专用 Ed25519 密钥，通过 `ssh-keygen -Y sign` 签名，无需服务器登录权限。建议直接用脚本。如需自行实现，请按以下顺序构造请求。

1. 将十进制 Unix 秒时间戳、换行符、UUID、换行符和原始 UTF-8 JSON 字节拼起来。使用 LF 换行。服务器允许 5 分钟时钟偏差。
2. 使用命名空间 `blog.yasing.top/api/agent/posts` 和 `sha512` 生成 [OpenSSH SSHSIG v1 签名](https://github.com/openssh/openssh-portable/blob/master/PROTOCOL.sshsig)。移除首尾标记和换行，保留中间的 Base64。
3. 设置 `Authorization: SSHSig <Base64>`、`X-Blog-Timestamp: <时间戳>` 和 `Idempotency-Key: <UUID>`。发送签名时使用的原始 JSON 字节，不要重新序列化。

## 维护投稿凭据

生产部署从 GitHub Actions 的仓库 Secrets 读取 `AGENT_POST_TOKEN_SHA256` 和 `AGENT_POST_SSH_PUBLIC_KEY`。前者是去掉行尾换行后计算的 SHA-256 小写十六进制摘要，后者是完整的单行 OpenSSH 公钥。Token 应使用 32 字节随机数据生成，编码后的字符串限 32 至 128 位英文字母、数字、下划线和短横线。

轮换时更新相应 Secret 并重新运行生产部署。撤销时删除相应 Secret 并重新部署，两项都为空时接口返回 404。每种方式同时支持一个有效凭据。私钥与原始 Token 仅保存在调用方，两者选其一提供给 Agent 即可。
