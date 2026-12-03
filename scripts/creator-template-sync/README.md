# 视频模板滚动同步

映雪生产主机每小时读取已获授权的来源。热门榜取前 12 组，每组保留最多 3 段。周榜明确返回零条时，使用总热门榜。最新榜按来源「最新」目录顺序翻页，取满 200 段不同的参考片。单组内优先按来源提供的上传日期排序，缺日期的片段沿用原列表顺序。

同组同时命中两张榜时，合并片段，保留热门参考片在详情里的原有顺序。同一个原片按摘要复用。来源请求失败，或完整翻页仍凑不齐 200 段时，保留上次成功发布的目录。

每个片段使用映雪 R2 的封面、预览和原片。同步器先按摘要查询对象，只有缺失的对象才传输文件，上传前校验内容、上传后校验 R2 元数据。全批文件就绪后，通过 PostgreSQL 单事务发布新榜、下架落榜的受管模板。后台人工编辑的模板和预设保留。历史文件和任务继续保留。

每组的 `ranks.hot`、`ranks.new` 分别记录热门榜、最新榜中的组名次，从 1 开始。最新片段另记录 1 至 200 的 `latestRank`，只写入来源实际有提供的上传日期。目录使用来源指定的封面、悬停预览和播放量。周榜为空时明确显示热门总榜。详情保留各模板已有的多语言选图提示、制作方法和出处。

## 安装

构建机需要 Python 3 和 pip。生产机使用 Python 3.8 以上、系统包 python3-requests 的证书与编码依赖、python3-cryptography、Docker CLI，以及现有映雪 PostgreSQL 与健康后端槽位。构建时按固定摘要打包 S3 SDK 和与其兼容的 requests，生产机无需联网安装 Python 依赖。

```sh
python scripts/creator-template-sync/build_bundle.py bundle.zip
# 将 bundle.zip 与 install.sh 放在生产主机同一临时目录，使用管理员权限执行
sh install.sh bundle.zip
```

定时器在启用后及其后每小时触发。主机重启后可补一次错过的整点检查。手动执行同一服务也会获取同一把锁。安装目录在 `/opt/yingxue-creator-template-sync`，上次成功的榜单及传输字节数记录在 `/var/lib/yingxue-creator-template-sync/last-success.json`。

```sh
systemctl list-timers yingxue-creator-template-sync.timer
journalctl -u yingxue-creator-template-sync.service -n 15
systemctl start yingxue-creator-template-sync.service
```

需要仅预览数量时，在有 requests 的环境中运行 `python scripts/creator-template-sync/sync_catalog.py`。此操作只读来源榜单，不连接映雪数据库或存储。
