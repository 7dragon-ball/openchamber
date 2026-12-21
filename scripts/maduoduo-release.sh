#!/usr/bin/env bash
#
# Maduoduo 2.0 本地打包 + 发布脚本
#
# 在一台 macOS 机器上完成：
#   1. 构建 mac 安装包（dmg + zip，本机原生签名）
#   2. 构建 Windows 安装包（本机跨平台，未签名）
#   3. 构建 Linux 安装包（本机跨平台，未签名，默认 arm64）
#   4. 校验产物（文件存在、版本号一致、签名身份、hdiutil、Windows PE / Linux ELF 架构、包内档位真值）
#   5. 可选：上传阿里云 OSS（固定下载 / 更新 feed / 版本归档）
#   6. 回读线上链接确认（固定下载 200、feed 版本与说明、归档大小一致）
#
# 与 1.0 版脚本的差异：
#   - 版本号不再由本脚本改写：--version 必须与 packages/electron/package.json
#     一致（先用根 scripts/bump-version.mjs 提交版本，再运行本脚本）。
#   - 不再准备 better-sqlite3 Windows 预编译（2.0 使用 node:sqlite 内置模块）。
#   - 构建统一走 packages/electron 的 package 链（品牌 + 构建档位）。
#   - 包内 feed 真值 = resources/web-dist/build-profile.json 的 id（运行时
#     updater 据此派生 feed URL），不再校验 app-update.yml。
#
# 设计原则不变：
#   - 校验永远先跑，缺前置条件一律非 0 退出，绝不静默降级。
#   - 安装包与 blockmap 先上传（版本化，永不覆盖），latest*.yml 最后上传
#     （no-store，发布开关）；固定下载别名 no-cache；版本归档 immutable。
#   - 全程无交互提示（非 TTY 也能跑）。
#
# 用法：
#   scripts/maduoduo-release.sh --version <x.y.z> [选项]
#
# 选项：
#   -v, --version <x.y.z>    发布版本号（必填，须与 packages/electron/package.json 一致）
#   -p, --platform <s>       mac | win | linux | all（默认 mac；all = mac + win；
#                            Windows/Linux 包在本机交叉构建，未签名；mac 轮需本机签名证书）
#                            Linux 默认 arm64，可用 MADUODUO_LINUX_ARCH=x64|arm64 覆盖
#       --flavor <f>         customer | channel | internal（默认 customer，等价于 MADUODUO_BUILD_CONFIG）
#       --publish            上传 OSS，覆盖固定下载链接（download/<flavor>/）
#       --publish-feed       生成并上传更新 feed（desktop/stable/<flavor>/）
#       --publish-archive    上传版本归档（maduoduo/<version>/）
#       --publish-all        等同 --publish --publish-feed --publish-archive
#       --skip-build         跳过构建，直接用现有产物校验/发布
#       --dry-run            只打印将要执行的命令
#   -q, --quiet              静默模式（只输出警告/错误/结果）
#   -h, --help               显示帮助
#
# 示例：
#   scripts/maduoduo-release.sh --version 2.0.0                     # 只打包 + 校验
#   scripts/maduoduo-release.sh --version 2.0.0 --publish           # 打包 + 校验 + 固定下载
#   scripts/maduoduo-release.sh --version 2.0.0 --publish-all       # 打包 + 校验 + 全量发布
#   scripts/maduoduo-release.sh --version 2.0.0 -p mac --publish-feed
#   scripts/maduoduo-release.sh --version 2.0.0 --skip-build --publish-all
#   scripts/maduoduo-release.sh --version 2.0.0 --flavor channel --publish

set -euo pipefail

# ── 基础路径 ────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ELECTRON_DIR="$REPO_ROOT/packages/electron"
DIST_DIR="$ELECTRON_DIR/dist"
MAC_DIST="$DIST_DIR"
WIN_DIST="$DIST_DIR"
LINUX_DIST="$DIST_DIR"

# ── OSS 约定（地址一律环境注入，见内部环境文档；仓库不硬编码）──────────────
OSS_BUCKET="${MADUODUO_OSS_BUCKET:-}"            # 如 oss://<bucket>/maduoduo
OSS_PUBLIC_BASE="${MADUODUO_OSS_PUBLIC_BASE:-}"  # 公网下载基址，如 https://<bucket>.oss-<region>.aliyuncs.com/maduoduo
OSS_REGION="${MADUODUO_OSS_REGION:-cn-beijing}"
CACHE_NO_CACHE="no-cache,no-store,must-revalidate"
CACHE_IMMUTABLE="public,max-age=31536000,immutable"
CACHE_NO_STORE="no-store"

# ── 默认值 ──────────────────────────────────────────────────────────────────
VERSION="${MADUODUO_VERSION:-}"
PLATFORM="mac"
LINUX_ARCH="${MADUODUO_LINUX_ARCH:-arm64}"
DO_PUBLISH=false
DO_PUBLISH_FEED=false
DO_PUBLISH_ARCHIVE=false
SKIP_BUILD=false
DRY_RUN=false
QUIET=false

# 签名（可用环境变量覆盖；必须长期使用同一张证书）。
# mac 用 CSC_KEYCHAIN（已导入证书的钥匙串）而不是 CSC_LINK，避开
# electron-builder 在 macOS 26 上的临时钥匙串缺陷；显式清空 CSC_LINK。
SIGNING_DIR="${MADUODUO_SIGNING_DIR:-$HOME/maduoduo-signing}"
CSC_LINK="${CSC_LINK:-$SIGNING_DIR/maduoduo-dev.p12}"   # 仅用于提示证书材料位置
CSC_NAME="${CSC_NAME:-Maduoduo Local Dev}"
CSC_KEYCHAIN="${CSC_KEYCHAIN:-$HOME/Library/Keychains/login.keychain-db}"

# 构建 profile / flavor
BUILD_PROFILE="${MADUODUO_BUILD_CONFIG:-packages/electron/build-profiles/customer.json}"

# 外部依赖目录（1.0 技能包 / 授权客户端）
V1_PACKAGE_DIR="$REPO_ROOT/../maduoduo1.0"
if [[ -n "${MADUODUO_V1_PACKAGE:-}" ]]; then
  V1_PACKAGE="$MADUODUO_V1_PACKAGE"
elif [[ -f "$V1_PACKAGE_DIR/maduoduo-darwin.tgz" ]]; then
  V1_PACKAGE="$V1_PACKAGE_DIR/maduoduo-darwin.tgz"
else
  V1_PACKAGE="$V1_PACKAGE_DIR/maduoduo-darwin.zip"
fi
LICENSOR_DIR="${MADUODUO_LICENSOR_CLIENT_DIR:-$REPO_ROOT/../licensor-client}"

# ── 输出 ────────────────────────────────────────────────────────────────────
if [[ -t 1 ]]; then
  C_RED='\033[0;31m'; C_GREEN='\033[0;32m'; C_YELLOW='\033[1;33m'; C_BLUE='\033[0;34m'; C_NC='\033[0m'
else
  C_RED=''; C_GREEN=''; C_YELLOW=''; C_BLUE=''; C_NC=''
fi

info()  { $QUIET || echo -e "${C_BLUE}[INFO]${C_NC} $*"; }
ok()    { $QUIET || echo -e "${C_GREEN}[ OK ]${C_NC} $*"; }
warn()  { echo -e "${C_YELLOW}[WARN]${C_NC} $*" >&2; }
err()   { echo -e "${C_RED}[FAIL]${C_NC} $*" >&2; }
step()  { $QUIET || { echo ""; echo -e "${C_BLUE}── $* ──${C_NC}"; }; }
die()   { err "$*"; exit 1; }

usage() {
  sed -n '3,52p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 0
}

# ── 参数解析 ────────────────────────────────────────────────────────────────
FLAVOR_ARG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -v|--version)  [[ $# -ge 2 ]] || die "--version 需要一个版本号"; VERSION="$2"; shift 2 ;;
    -p|--platform) [[ $# -ge 2 ]] || die "--platform 需要一个取值"; PLATFORM="$2"; shift 2 ;;
    --flavor)      [[ $# -ge 2 ]] || die "--flavor 需要一个取值"; FLAVOR_ARG="$2"; shift 2 ;;
    --publish)         DO_PUBLISH=true; shift ;;
    --publish-feed)    DO_PUBLISH_FEED=true; shift ;;
    --publish-archive) DO_PUBLISH_ARCHIVE=true; shift ;;
    --publish-all)     DO_PUBLISH=true; DO_PUBLISH_FEED=true; DO_PUBLISH_ARCHIVE=true; shift ;;
    --skip-build)  SKIP_BUILD=true; shift ;;
    --dry-run)     DRY_RUN=true; shift ;;
    -q|--quiet)    QUIET=true; shift ;;
    -h|--help)     usage ;;
    *)             die "未知参数：$1（用 --help 查看用法）" ;;
  esac
done

case "$PLATFORM" in
  mac|win|linux|all) ;;
  *) die "--platform 只能是 mac / win / linux / all，得到：$PLATFORM" ;;
esac
case "$LINUX_ARCH" in
  arm64|x64) ;;
  *) die "MADUODUO_LINUX_ARCH 只能是 arm64 / x64，得到：$LINUX_ARCH" ;;
esac

# --flavor 覆盖构建 profile（等价于 MADUODUO_BUILD_CONFIG=<flavor>.json）
if [[ -n "$FLAVOR_ARG" ]]; then
  case "$FLAVOR_ARG" in
    customer|channel|internal) ;;
    *) die "--flavor 只能是 customer / channel / internal，得到：$FLAVOR_ARG" ;;
  esac
  BUILD_PROFILE="packages/electron/build-profiles/$FLAVOR_ARG.json"
fi

BUILD_MAC=false; BUILD_WIN=false; BUILD_LINUX=false
[[ "$PLATFORM" == "mac" || "$PLATFORM" == "all" ]] && BUILD_MAC=true
[[ "$PLATFORM" == "win" || "$PLATFORM" == "all" ]] && BUILD_WIN=true
[[ "$PLATFORM" == "linux" ]] && BUILD_LINUX=true

# ── 命令执行封装（支持 --dry-run）────────────────────────────────────────────
run() {
  local cwd="$1"; shift
  local -a envs=()
  while [[ $# -gt 0 && "$1" != "--" ]]; do envs+=("$1"); shift; done
  [[ $# -gt 0 ]] || die "run() 缺少 '--' 分隔符"
  shift
  [[ $# -gt 0 ]] || die "run() 缺少命令"
  local -a cmd=("$@")

  if $DRY_RUN; then
    local shown="$cwd"
    [[ "$cwd" == "$REPO_ROOT" ]] && shown="<repo>"
    if [[ ${#envs[@]} -gt 0 ]]; then
      echo "    (cd $shown && env ${envs[*]} ${cmd[*]})"
    else
      echo "    (cd $shown && ${cmd[*]})"
    fi
    return 0
  fi

  if $QUIET; then
    mkdir -p "$DIST_DIR"
    local log_file="$DIST_DIR/maduoduo-release.log" status=0
    if [[ ${#envs[@]} -gt 0 ]]; then
      ( cd "$cwd" && env "${envs[@]}" "${cmd[@]}" ) >>"$log_file" 2>&1 || status=$?
    else
      ( cd "$cwd" && "${cmd[@]}" ) >>"$log_file" 2>&1 || status=$?
    fi
    if [[ "$status" -ne 0 ]]; then
      tail -n 80 "$log_file" >&2
      return "$status"
    fi
    return 0
  fi

  if [[ ${#envs[@]} -gt 0 ]]; then
    ( cd "$cwd" && env "${envs[@]}" "${cmd[@]}" )
  else
    ( cd "$cwd" && "${cmd[@]}" )
  fi
}

# ── 版本 / flavor / 品牌解析 ────────────────────────────────────────────────
read_profile_id() {
  node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));process.stdout.write(p.id)" \
    "$REPO_ROOT/$BUILD_PROFILE" 2>/dev/null || true
}

read_pkg_version() {
  node -e "process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).version)" \
    "$ELECTRON_DIR/package.json"
}

read_brand_product_name() {
  ( cd "$REPO_ROOT" && node --input-type=module -e "
    import { readBrandProfile } from './packages/electron/brand.mjs';
    process.stdout.write(readBrandProfile(process.env).productName);
  " ) 2>/dev/null || echo "Maduoduo"
}

# ── 1. 前置校验 ─────────────────────────────────────────────────────────────
FLAGS=()
check_file() { # <path> <说明> <追加提示>
  local path="$1" label="$2" hint="${3:-}"
  if [[ ! -f "$path" ]]; then
    FLAGS+=("$label 不存在：$path")
    if [[ -n "$hint" ]]; then FLAGS+=("    → $hint"); fi
  elif [[ ! -s "$path" ]]; then
    FLAGS+=("$label 是空文件：$path")
  fi
  return 0
}

preflight() {
  step "前置校验"

  [[ -n "$VERSION" ]] || die "缺少发布版本号，请用 --version <x.y.z> 或设置 MADUODUO_VERSION"
  if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    die "版本号格式非法：${VERSION}（期望 x.y.z，例如 2.0.0）"
  fi

  # 版本必须与仓库当前版本一致（2.0 的版本由 scripts/bump-version.mjs 提前提交）
  local current; current="$(read_pkg_version)"
  [[ "$current" == "$VERSION" ]] \
    || die "packages/electron/package.json 当前版本是 ${current}，与 --version $VERSION 不一致；请先运行 node scripts/bump-version.mjs $VERSION 并提交"

  [[ "$(uname -s)" == "Darwin" ]] || die "本脚本只能在 macOS 上运行（dmg 打包与签名依赖 macOS 工具链）"
  [[ "$(uname -m)" == "arm64" ]] || die "本脚本只支持 Apple Silicon（产物路径固定为 mac-arm64），当前架构：$(uname -m)"

  if $BUILD_WIN && ! $SKIP_BUILD; then
    command -v rustup >/dev/null 2>&1 || FLAGS+=("缺少 rustup（Windows 通知器交叉编译需要，https://rustup.rs）")
    command -v cargo  >/dev/null 2>&1 || FLAGS+=("缺少 cargo（Windows 通知器交叉编译需要，https://rustup.rs）")
    command -v x86_64-w64-mingw32-gcc >/dev/null 2>&1 || FLAGS+=("缺少 x86_64-w64-mingw32-gcc（Windows 通知器交叉链接需要：brew install mingw-w64）")
  fi

  if $BUILD_LINUX && ! $SKIP_BUILD; then
    command -v rustup >/dev/null 2>&1 || FLAGS+=("缺少 rustup（Linux 通知器交叉编译需要，https://rustup.rs）")
    command -v cargo  >/dev/null 2>&1 || FLAGS+=("缺少 cargo（Linux 通知器交叉编译需要，https://rustup.rs）")
    command -v gar >/dev/null 2>&1 || FLAGS+=("缺少 gar（Linux deb 打包需要 GNU binutils：brew install binutils 并将 /opt/homebrew/opt/binutils/bin 加入 PATH）")
    command -v rpmbuild >/dev/null 2>&1 || FLAGS+=("缺少 rpmbuild（Linux rpm 打包需要：brew install rpm）")
  fi

  if $BUILD_LINUX && ($DO_PUBLISH || $DO_PUBLISH_FEED || $DO_PUBLISH_ARCHIVE); then
    FLAGS+=("Linux 包暂未接入 OSS 发布与更新 feed；本次只支持构建与校验")
  fi

  command -v bun  >/dev/null 2>&1 || FLAGS+=("缺少 bun（构建工具链）")
  command -v node >/dev/null 2>&1 || FLAGS+=("缺少 node（构建脚本运行时）")

  if [[ ! -f "$REPO_ROOT/$BUILD_PROFILE" ]]; then
    FLAGS+=("构建 profile 不存在：$REPO_ROOT/$BUILD_PROFILE")
  fi

  if $BUILD_MAC; then
    if ! security find-identity -v -p codesigning "$CSC_KEYCHAIN" 2>/dev/null | grep -q "\"$CSC_NAME\""; then
      FLAGS+=("代码签名身份 \"$CSC_NAME\" 不在钥匙串中：$CSC_KEYCHAIN")
      FLAGS+=("    → 先导入证书材料 (${CSC_LINK##*/})：security import \"$CSC_LINK\" -k \"$CSC_KEYCHAIN\" -P <p12 密码> -T /usr/bin/codesign")
    fi
    if [[ "$CSC_NAME" != "Maduoduo Local Dev" ]]; then
      if [[ "${MADUODUO_ALLOW_CERT_CHANGE:-}" == "1" ]]; then
        warn "CSC_NAME=\"$CSC_NAME\" 与约定的 \"Maduoduo Local Dev\" 不一致；已按 MADUODUO_ALLOW_CERT_CHANGE=1 放行，但更换证书会导致已装用户无法自更新。"
      else
        FLAGS+=("CSC_NAME=\"$CSC_NAME\" 与约定的 \"Maduoduo Local Dev\" 不一致；更换证书会导致已装用户无法自更新")
        FLAGS+=("    → 如确认要更换证书，请显式设置 MADUODUO_ALLOW_CERT_CHANGE=1 重新运行")
      fi
    fi
  fi

  # 授权客户端与 1.0 技能包（customer/channel 档构建必需；--skip-build 只验包内产物）
  if ($BUILD_MAC || $BUILD_WIN || $BUILD_LINUX) && ! $SKIP_BUILD; then
    if [[ ! -f "$ELECTRON_DIR/resources/dev-skills/README.md" ]]; then
      FLAGS+=("dev-skills 子模块未初始化：$ELECTRON_DIR/resources/dev-skills")
      FLAGS+=("    → 运行 git submodule update --init packages/electron/resources/dev-skills")
    fi
    if [[ "$FLAVOR_ARG" != "internal" && "${BUILD_PROFILE}" != *internal.json ]]; then
      if $BUILD_MAC; then
        check_file "$LICENSOR_DIR/licensor-client" "授权客户端 (licensor-client)" \
          "放到 ${LICENSOR_DIR}，或用 MADUODUO_LICENSOR_CLIENT_DIR 指定目录"
      fi
      if $BUILD_WIN; then
        check_file "$LICENSOR_DIR/licensor-client.exe" "Windows 授权客户端 (licensor-client.exe)" \
          "放到 ${LICENSOR_DIR}，或用 MADUODUO_LICENSOR_CLIENT_DIR 指定目录"
      fi
      if $BUILD_LINUX; then
        check_file "$LICENSOR_DIR/licensor-client-linux-$LINUX_ARCH" "Linux 授权客户端 (licensor-client-linux-$LINUX_ARCH)" \
          "放到 ${LICENSOR_DIR}，或用 MADUODUO_LICENSOR_CLIENT_DIR 指定目录"
      fi
      check_file "$V1_PACKAGE" "Maduoduo 1.0 技能包" \
        "放到 ${V1_PACKAGE}，或用 MADUODUO_V1_PACKAGE 指定 tgz/zip"
    else
      [[ -f "$V1_PACKAGE" ]] || warn "internal 档未找到 1.0 技能包（$V1_PACKAGE），将降级为内置技能集"
    fi
  fi

  # 发布：ossutil 与配置（OSS 地址一律环境注入）
  if $DO_PUBLISH || $DO_PUBLISH_FEED || $DO_PUBLISH_ARCHIVE; then
    command -v ossutil >/dev/null 2>&1 || FLAGS+=("缺少 ossutil（发布到 OSS 需要）")
    if [[ ! -f "$HOME/.ossutilconfig" ]]; then
      FLAGS+=("缺少 ossutil 配置：$HOME/.ossutilconfig（需含 OSS 访问凭证）")
    fi
    [[ -n "$OSS_BUCKET" ]] || FLAGS+=("缺少 MADUODUO_OSS_BUCKET（如 oss://<bucket>/maduoduo；地址见内部环境文档，仓库不硬编码）")
    [[ -n "$OSS_PUBLIC_BASE" ]] || FLAGS+=("缺少 MADUODUO_OSS_PUBLIC_BASE（公网下载基址；地址见内部环境文档）")
    if $DO_PUBLISH_FEED; then
      [[ -n "${MADUODUO_UPDATE_FEED_BASE:-}" ]] || FLAGS+=("缺少 MADUODUO_UPDATE_FEED_BASE（feed staging 必填；地址见内部环境文档）")
    fi
    command -v curl >/dev/null 2>&1 || FLAGS+=("缺少 curl（发布后回读固定链接需要）")
  fi

  # 客户端更新 feed 基址：构建期注入包内 build-profile.json
  if ($BUILD_MAC || $BUILD_WIN || $BUILD_LINUX) && ! $SKIP_BUILD; then
    [[ -n "${MADUODUO_UPDATE_FEED_BASE:-}" ]] || FLAGS+=("缺少 MADUODUO_UPDATE_FEED_BASE（客户端更新 feed 基址，打包期注入；地址见内部环境文档）")
  fi

  # 注入客户端的 feed 基址必须与实际上传/回读的 OSS 公网基址同源
  if [[ -n "${MADUODUO_UPDATE_FEED_BASE:-}" && -n "${MADUODUO_OSS_PUBLIC_BASE:-}" ]]; then
    expected_feed_base="${MADUODUO_OSS_PUBLIC_BASE%/}/desktop/stable"
    if [[ "${MADUODUO_UPDATE_FEED_BASE%/}" != "$expected_feed_base" && "${MADUODUO_ALLOW_FEED_BASE_MISMATCH:-}" != "1" ]]; then
      FLAGS+=("MADUODUO_UPDATE_FEED_BASE（${MADUODUO_UPDATE_FEED_BASE}）与 OSS 公网基址（${MADUODUO_OSS_PUBLIC_BASE}）不同源：期望 $expected_feed_base；确认要用不同源时设 MADUODUO_ALLOW_FEED_BASE_MISMATCH=1")
    fi
  fi

  if [[ ${#FLAGS[@]} -gt 0 ]]; then
    err "前置条件不满足，已中止（未做任何构建/上传）："
    local line
    for line in "${FLAGS[@]}"; do err "  - $line"; done
    exit 1
  fi

  FLAVOR="$(read_profile_id)"
  [[ -n "$FLAVOR" ]] || die "无法从 $BUILD_PROFILE 解析出 profile id"
  case "$FLAVOR" in
    customer|channel|internal) ;;
    *) die "不支持的 profile：${FLAVOR}（仅支持 customer / channel / internal）" ;;
  esac

  OSS_FIXED_DIR_BASE="$OSS_BUCKET/download"       # 固定下载：再拼 /<flavor>
  OSS_DESKTOP_DIR="$OSS_BUCKET/desktop/stable"    # feed：再拼 /<flavor>
  OSS_ARCHIVE_ROOT="$OSS_BUCKET"                  # 版本归档：再拼 /<version>

  PRODUCT="$(read_brand_product_name)"
  [[ -n "$PRODUCT" ]] || PRODUCT="Maduoduo"

  info "仓库根目录   : $REPO_ROOT"
  info "发布版本号   : $VERSION"
  info "构建平台     : $PLATFORM"
  info "profile/flavor: $BUILD_PROFILE ($FLAVOR)"
  info "品牌产物名   : $PRODUCT"
  info "签名身份     : $CSC_NAME"
  info "上传 OSS     : 固定下载=$DO_PUBLISH feed=$DO_PUBLISH_FEED 归档=$DO_PUBLISH_ARCHIVE"
}

# ── 2. 构建 ─────────────────────────────────────────────────────────────────
build_mac() {
  step "构建 macOS 安装包（原生签名）"
  # 走包内 package 链（web 资产 / Skills / OpenCode 运行时 / 打包一体完成）。
  # 显式清空 CSC_LINK / CSC_KEY_PASSWORD：避开临时钥匙串缺陷，也防止父 shell
  # 已导出的同名变量泄漏进子进程。
  run "$REPO_ROOT" \
    "CSC_LINK=" "CSC_KEY_PASSWORD=" \
    "CSC_KEYCHAIN=$CSC_KEYCHAIN" "CSC_NAME=$CSC_NAME" \
    "MADUODUO_BUILD_CONFIG=$BUILD_PROFILE" \
    "MADUODUO_LICENSOR_CLIENT_DIR=$LICENSOR_DIR" \
    "MADUODUO_V1_PACKAGE=$V1_PACKAGE" \
    -- bun run electron:build
  ok "macOS 构建完成"
}

build_win() {
  step "构建 Windows 安装包（本机交叉构建）"
  # 目标平台显式传 win32/x64：ripgrep、OpenCode server/CLI、licensor-client、
  # 通知器与 package.mjs 均按目标平台 staging；清空 macOS 签名变量避免签 exe。
  run "$REPO_ROOT" \
    "CSC_LINK=" "CSC_KEY_PASSWORD=" "CSC_NAME=" "CSC_KEYCHAIN=" \
    "OPENCHAMBER_TARGET_PLATFORM=win32" "OPENCHAMBER_TARGET_ARCH=x64" \
    "MADUODUO_BUILD_CONFIG=$BUILD_PROFILE" \
    "MADUODUO_LICENSOR_CLIENT_DIR=$LICENSOR_DIR" \
    "MADUODUO_V1_PACKAGE=$V1_PACKAGE" \
    "MADUODUO_UPDATE_FEED_BASE=${MADUODUO_UPDATE_FEED_BASE:-}" \
    -- bun run electron:build -- --publish=never
  ok "Windows 构建完成"
}

build_linux() {
  step "构建 Linux 安装包（本机交叉构建，${LINUX_ARCH}）"
  # 目标平台显式传 linux/<arch>：ripgrep、OpenCode server/CLI、licensor-client、
  # 通知器与 package.mjs 均按目标平台 staging；清空 macOS 签名变量避免误签。
  run "$REPO_ROOT" \
    "CSC_LINK=" "CSC_KEY_PASSWORD=" "CSC_NAME=" "CSC_KEYCHAIN=" \
    "OPENCHAMBER_TARGET_PLATFORM=linux" "OPENCHAMBER_TARGET_ARCH=$LINUX_ARCH" \
    "MADUODUO_BUILD_CONFIG=$BUILD_PROFILE" \
    "MADUODUO_LICENSOR_CLIENT_DIR=$LICENSOR_DIR" \
    "MADUODUO_V1_PACKAGE=$V1_PACKAGE" \
    "MADUODUO_UPDATE_FEED_BASE=${MADUODUO_UPDATE_FEED_BASE:-}" \
    -- bun run electron:build -- --publish=never
  ok "Linux 构建完成"
}

# ── 3. 校验 ─────────────────────────────────────────────────────────────────
MAC_DMG=""; MAC_ZIP=""; WIN_EXE=""; WIN_BLOCKMAP=""
LINUX_DEB=""; LINUX_APPIMAGE=""; LINUX_RPM=""

require_file() { [[ -f "$1" ]] || die "$2 不存在：$1"; }

# 包内档位真值：resources/web-dist/build-profile.json 的 id 必须等于本次 flavor
verify_flavor_truth() { # <packaged-build-profile-json>
  local file="$1"
  require_file "$file" "包内档位真值文件"
  local packaged_flavor
  packaged_flavor="$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).id||''))" "$file")"
  [[ "$packaged_flavor" == "$FLAVOR" ]] \
    || die "包内档位（${packaged_flavor}）与本次发布档位（${FLAVOR}）不一致：$file"
  local packaged_feed_base
  packaged_feed_base="$(node -e "process.stdout.write(String(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).updateFeedBase||'').trim().replace(/\\/+$/, ''))" "$file")"
  [[ "$packaged_feed_base" == https://* ]] \
    || die "包内 updateFeedBase 缺失或非 https（构建时未注入 MADUODUO_UPDATE_FEED_BASE？）：$file"
  if [[ -n "${MADUODUO_UPDATE_FEED_BASE:-}" ]]; then
    local injected="${MADUODUO_UPDATE_FEED_BASE%/}"
    [[ "$packaged_feed_base" == "$injected" ]] \
      || die "包内 updateFeedBase（${packaged_feed_base}）与本次发布注入的基址（${injected}）不一致：$file"
  fi
}

verify_mac() {
  step "校验 macOS 产物"
  MAC_DMG="$MAC_DIST/$PRODUCT-$VERSION-$FLAVOR-mac-arm64.dmg"
  MAC_ZIP="$MAC_DIST/$PRODUCT-$VERSION-$FLAVOR-mac-arm64.zip"
  local app="$MAC_DIST/mac-arm64/$PRODUCT.app"

  if $DRY_RUN; then
    info "(dry-run) 将校验 ${MAC_DMG}、zip、签名身份 \"$CSC_NAME\"、hdiutil、包内档位"
    return 0
  fi

  require_file "$MAC_DMG" "dmg"
  require_file "$MAC_ZIP" "zip（更新/差分用）"
  [[ -d "$app" ]] || die "未找到已签名的 App：$app"
  local packaged_version
  packaged_version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
  [[ "$packaged_version" == "$VERSION" ]] || die "macOS 包版本不符：期望 $VERSION，实际 $packaged_version"

  local authority
  authority="$(codesign -dvvv "$app" 2>&1 | sed -n 's/^Authority=//p' | head -1 || true)"
  [[ "$authority" == "$CSC_NAME" ]] \
    || die "签名身份不符：期望 \"$CSC_NAME\"，实际 \"${authority:-无}\"（ad-hoc 或换证书都会导致自更新失败）"
  ok "签名身份      : $authority"

  codesign --verify --deep --strict "$app" || die "codesign --verify --deep --strict 失败"
  ok "签名校验      : 通过"

  hdiutil verify "$MAC_DMG" >/dev/null 2>&1 || die "hdiutil verify 失败：$MAC_DMG"
  ok "dmg 完整性    : 通过"

  verify_flavor_truth "$app/Contents/Resources/web-dist/build-profile.json"
  ok "更新档位      : ${FLAVOR}（feed 由运行时按档位派生）"
  if [[ "$FLAVOR" != "internal" ]]; then
    require_file "$app/Contents/Resources/maduoduo-runtime/licensor-client" "macOS 授权客户端"
    ok "授权客户端    : 已打包"
  fi
}

verify_win() {
  step "校验 Windows 产物"
  WIN_EXE="$DIST_DIR/$PRODUCT-$VERSION-$FLAVOR-win-x64.exe"
  WIN_BLOCKMAP="$WIN_EXE.blockmap"

  if $DRY_RUN; then
    info "(dry-run) 将校验 $WIN_EXE 与其 blockmap"
    return 0
  fi

  require_file "$WIN_EXE" "Windows 安装包"
  require_file "$WIN_BLOCKMAP" "blockmap（差分用）"
  [[ -s "$WIN_EXE" ]] || die "Windows 安装包为空：$WIN_EXE"
  local unpacked="$DIST_DIR/win-unpacked"
  require_file "$unpacked/$PRODUCT.exe" "Windows 主程序"
  require_file "$unpacked/resources/opencode-cli/opencode.exe" "Windows OpenCode"
  require_file "$unpacked/resources/opencode-server/assets/manifest.json" "Windows OpenCode server manifest"
  require_file "$unpacked/resources/opencode-cli/manifest.json" "Windows OpenCode CLI manifest"
  require_file "$unpacked/resources/ripgrep/rg.exe" "Windows ripgrep"
  require_file "$unpacked/resources/notifier/openchamber-notifier.exe" "Windows 通知器"

  local pe
  for pe in \
    "$unpacked/$PRODUCT.exe" \
    "$unpacked/resources/opencode-cli/opencode.exe" \
    "$unpacked/resources/ripgrep/rg.exe" \
    "$unpacked/resources/notifier/openchamber-notifier.exe"; do
    file "$pe" | grep -q 'PE32+ executable.*x86-64' \
      || die "不是 x64 Windows PE 可执行文件：$pe（$(file "$pe")）"
  done

  node -e "
    const fs = require('fs');
    const assertTarget = (file, label) => {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (manifest.platform !== 'win32' || manifest.arch !== 'x64') {
        console.error(label + ': got ' + manifest.platform + '-' + manifest.arch);
        process.exit(1);
      }
    };
    assertTarget(process.argv[1], 'opencode-server');
    assertTarget(process.argv[2], 'opencode-cli');
  " "$unpacked/resources/opencode-server/assets/manifest.json" "$unpacked/resources/opencode-cli/manifest.json" \
    || die "Windows 包内 OpenCode server/CLI 不是 win32-x64 产物"

  verify_flavor_truth "$unpacked/resources/web-dist/build-profile.json"
  if ! $SKIP_BUILD; then
    OPENCHAMBER_TARGET_PLATFORM=win32 OPENCHAMBER_TARGET_ARCH=x64 \
      node "$ELECTRON_DIR/scripts/verify-opencode-server.mjs" --staged \
      || die "Windows OpenCode server staged 校验失败"
    OPENCHAMBER_OPENCODE_CLI_PLATFORM=win32 OPENCHAMBER_TARGET_ARCH=x64 \
      node "$ELECTRON_DIR/scripts/verify-opencode-cli.mjs" --staged \
      || die "Windows OpenCode CLI staged 校验失败"
  fi
  if [[ "$FLAVOR" != "internal" ]]; then
    require_file "$unpacked/resources/maduoduo-runtime/licensor-client.exe" "Windows 授权客户端"
    file "$unpacked/resources/maduoduo-runtime/licensor-client.exe" | grep -q 'PE32+ executable.*x86-64' \
      || die "Windows 授权客户端不是 x64 PE：$unpacked/resources/maduoduo-runtime/licensor-client.exe"
    ok "授权客户端    : 已打包"
  fi
  ok "Windows 安装包: $(basename "$WIN_EXE")"
}

verify_linux() {
  step "校验 Linux 产物（${LINUX_ARCH}）"
  local deb_arch="$LINUX_ARCH"
  local appimage_arch="$LINUX_ARCH"
  local rpm_arch="$LINUX_ARCH"
  if [[ "$LINUX_ARCH" == "x64" ]]; then
    deb_arch="amd64"
    appimage_arch="x86_64"
    rpm_arch="x86_64"
  elif [[ "$LINUX_ARCH" == "arm64" ]]; then
    rpm_arch="aarch64"
  fi
  LINUX_DEB="$LINUX_DIST/$PRODUCT-$VERSION-$FLAVOR-linux-$deb_arch.deb"
  LINUX_APPIMAGE="$LINUX_DIST/$PRODUCT-$VERSION-$FLAVOR-linux-$appimage_arch.AppImage"
  LINUX_RPM="$LINUX_DIST/$PRODUCT-$VERSION-$FLAVOR-linux-$rpm_arch.rpm"
  local unpacked="$LINUX_DIST/linux-unpacked"
  [[ "$LINUX_ARCH" == "x64" ]] || unpacked="$LINUX_DIST/linux-$LINUX_ARCH-unpacked"

  if $DRY_RUN; then
    info "(dry-run) 将校验 ${LINUX_DEB}、${LINUX_APPIMAGE}、${LINUX_RPM} 与 ${unpacked}"
    return 0
  fi

  require_file "$LINUX_DEB" "Linux deb 安装包"
  require_file "$LINUX_APPIMAGE" "Linux AppImage 安装包"
  require_file "$LINUX_RPM" "Linux rpm 安装包"
  [[ -s "$LINUX_DEB" ]] || die "Linux deb 安装包为空：$LINUX_DEB"
  file "$LINUX_DEB" | grep -q 'Debian binary package' \
    || die "不是有效的 Debian 安装包（缺 GNU gar？）：$LINUX_DEB（$(file "$LINUX_DEB")）"
  require_file "$unpacked/openchamber" "Linux 主程序"
  require_file "$unpacked/resources/opencode-cli/opencode" "Linux OpenCode"
  require_file "$unpacked/resources/opencode-server/assets/manifest.json" "Linux OpenCode server manifest"
  require_file "$unpacked/resources/opencode-cli/manifest.json" "Linux OpenCode CLI manifest"
  require_file "$unpacked/resources/ripgrep/rg" "Linux ripgrep"
  require_file "$unpacked/resources/notifier/openchamber-notifier" "Linux 通知器"

  node --input-type=module -e "
    import { readElfArchitecture } from '$ELECTRON_DIR/scripts/binary-architecture.mjs';
    const expected = process.argv[1];
    for (const file of process.argv.slice(2)) {
      const actual = readElfArchitecture(file);
      if (actual !== expected) {
        console.error(file + ': got ' + actual + ', expected ' + expected);
        process.exit(1);
      }
    }
  " "$LINUX_ARCH" \
    "$unpacked/openchamber" \
    "$unpacked/resources/opencode-cli/opencode" \
    "$unpacked/resources/ripgrep/rg" \
    "$unpacked/resources/notifier/openchamber-notifier" \
    "$LINUX_APPIMAGE" \
    || die "Linux 包内可执行文件不是 ${LINUX_ARCH} ELF 产物"

  node -e "
    const fs = require('fs');
    const assertTarget = (file, label) => {
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (manifest.platform !== 'linux' || manifest.arch !== process.argv[3]) {
        console.error(label + ': got ' + manifest.platform + '-' + manifest.arch);
        process.exit(1);
      }
    };
    assertTarget(process.argv[1], 'opencode-server');
    assertTarget(process.argv[2], 'opencode-cli');
  " "$unpacked/resources/opencode-server/assets/manifest.json" "$unpacked/resources/opencode-cli/manifest.json" "$LINUX_ARCH" \
    || die "Linux 包内 OpenCode server/CLI 不是 linux-${LINUX_ARCH} 产物"

  verify_flavor_truth "$unpacked/resources/web-dist/build-profile.json"
  if ! $SKIP_BUILD; then
    OPENCHAMBER_TARGET_PLATFORM=linux OPENCHAMBER_TARGET_ARCH="$LINUX_ARCH" \
      node "$ELECTRON_DIR/scripts/verify-opencode-server.mjs" --staged \
      || die "Linux OpenCode server staged 校验失败"
    OPENCHAMBER_OPENCODE_CLI_PLATFORM=linux OPENCHAMBER_TARGET_ARCH="$LINUX_ARCH" \
      node "$ELECTRON_DIR/scripts/verify-opencode-cli.mjs" --staged \
      || die "Linux OpenCode CLI staged 校验失败"
  fi
  if [[ "$FLAVOR" != "internal" ]]; then
    require_file "$unpacked/resources/maduoduo-runtime/licensor-client" "Linux 授权客户端"
    node --input-type=module -e "
      import { readElfArchitecture } from '$ELECTRON_DIR/scripts/binary-architecture.mjs';
      const actual = readElfArchitecture(process.argv[1]);
      if (actual !== process.argv[2]) {
        console.error('licensor-client: got ' + actual + ', expected ' + process.argv[2]);
        process.exit(1);
      }
    " "$unpacked/resources/maduoduo-runtime/licensor-client" "$LINUX_ARCH" \
      || die "Linux 授权客户端不是 ${LINUX_ARCH} ELF"
    ok "授权客户端    : 已打包"
  fi
  ok "Linux 安装包  : $(basename "$LINUX_DEB") / $(basename "$LINUX_APPIMAGE") / $(basename "$LINUX_RPM")"
}

print_hashes() {
  if $QUIET && ! $DRY_RUN; then return 0; fi
  step "产物摘要"
  local f
  for f in "$MAC_DMG" "$MAC_ZIP" "$WIN_EXE" "$WIN_BLOCKMAP" "$LINUX_DEB" "$LINUX_APPIMAGE" "$LINUX_RPM"; do
    [[ -f "$f" ]] || continue
    if $DRY_RUN; then
      echo "    sha256  $(basename "$f")"
    else
      printf '    %s  %s\n' "$(shasum -a 256 "$f" | awk '{print $1}')" "$(basename "$f")"
    fi
  done
}

# ── 4. 发布 ─────────────────────────────────────────────────────────────────

# upload_oss <src> <dest> <cache-control>
upload_oss() {
  local src="$1" dest="$2" cache="$3"
  $DRY_RUN || require_file "$src" "待上传文件"
  run "$REPO_ROOT" -- ossutil cp -f --region "$OSS_REGION" --cache-control "$cache" "$src" "$dest"
}

publish() {
  step "上传到 OSS"

  local fixed_dir="$OSS_FIXED_DIR_BASE/$FLAVOR"

  if $BUILD_MAC; then
    # 固定别名：链接不变、内容更新 → 必须 no-cache
    run "$REPO_ROOT" -- ossutil cp -f --region "$OSS_REGION" --cache-control "$CACHE_NO_CACHE" \
      --content-type application/x-apple-diskimage --content-disposition attachment \
      "$MAC_DMG" "$fixed_dir/Maduoduo-mac-arm64.dmg"
  fi

  if $BUILD_WIN; then
    run "$REPO_ROOT" -- ossutil cp -f --region "$OSS_REGION" --cache-control "$CACHE_NO_CACHE" \
      --content-type application/x-msdownload --content-disposition attachment \
      "$WIN_EXE" "$fixed_dir/Maduoduo-win-x64.exe"
  fi

  ok "OSS 上传完成：$fixed_dir/"
}

# feed 元数据文件名：按本次构建的平台推导，与 prepare-update-feed.mjs 的产物一致。
feed_metadata_names() {
  $BUILD_MAC && printf 'latest-mac.yml\n'
  $BUILD_WIN && printf 'latest.yml\n'
  return 0
}

publish_feed() {
  step "生成并上传更新 feed"

  local feed_stage="$DIST_DIR/update-feed"
  local feed_dir="$OSS_DESKTOP_DIR/$FLAVOR"
  local name metadata

  if $DRY_RUN; then
    info "(dry-run) 将生成 feed 元数据到 $feed_stage/$FLAVOR 并上传到 $feed_dir"
  else
    rm -rf "$feed_stage"
  fi

  local dist_mac="$MAC_DIST" dist_win="$WIN_DIST"
  if ! $BUILD_MAC; then dist_mac="$feed_stage/empty-mac"; fi
  if ! $BUILD_WIN; then dist_win="$feed_stage/empty-win"; fi

  if ! $DRY_RUN && [[ -z "${MADUODUO_RELEASE_NOTES_FROM:-}" ]]; then
    warn "未设置 MADUODUO_RELEASE_NOTES_FROM：release notes 会从全部历史版本累加，更新弹窗随版本增多变长；建议设为上一个发布版本"
  fi

  # 从构建产物生成无版本号的 feed 布局（electron-updater 消费 latest*.yml）。
  # 单平台发布时把另一平台的 dist 指向空目录，隔离历史构建遗留的旧 manifest
  # （否则旧版本号与旧 releaseNotes 会污染本次 feed）。
  run "$ELECTRON_DIR" \
    "MADUODUO_DIST_DIR_MAC=$dist_mac" \
    "MADUODUO_DIST_DIR_WIN=$dist_win" \
    "MADUODUO_FEED_DIR=$feed_stage" \
    "MADUODUO_BUILD_CONFIG=$BUILD_PROFILE" \
    "MADUODUO_OSS_PREFIX=$OSS_DESKTOP_DIR" \
    "MADUODUO_UPDATE_FEED_BASE=${MADUODUO_UPDATE_FEED_BASE:-}" \
    -- node scripts/prepare-update-feed.mjs

  # 上传前先校验本地生成的元数据：版本号必须匹配 --version，且必须带 releaseNotes。
  # 放在这里而不是等回读，是为了避免「feed 已上线、脚本却非 0 退出」。
  if ! $DRY_RUN; then
    while IFS= read -r name; do
      [[ -n "$name" ]] || continue
      metadata="$feed_stage/$FLAVOR/$name"
      require_file "$metadata" "更新 feed 元数据"
      if ! grep -qxF "version: $VERSION" "$metadata"; then
        die "${name} 的版本号不是 ${VERSION}（构建产物与 --version 不一致；--skip-build 时请先构建该版本）：$metadata"
      fi
      if ! grep -qF 'releaseNotes:' "$metadata"; then
        die "$name 缺少 releaseNotes 字段；请在 release-notes/ 或 CHANGELOG.md 中填写更新说明"
      fi
    done < <(feed_metadata_names)
  fi

  # 顺序固定：先产物（版本化，永不覆盖），后 metadata（发布开关，必须最后）
  if $BUILD_MAC; then
    upload_oss "$MAC_ZIP"          "$feed_dir/" "$CACHE_IMMUTABLE"
    upload_oss "$MAC_ZIP.blockmap" "$feed_dir/" "$CACHE_IMMUTABLE"
  fi
  if $BUILD_WIN; then
    upload_oss "$WIN_EXE"          "$feed_dir/" "$CACHE_IMMUTABLE"
    upload_oss "$WIN_EXE.blockmap" "$feed_dir/" "$CACHE_IMMUTABLE"
  fi

  while IFS= read -r name; do
    [[ -n "$name" ]] || continue
    upload_oss "$feed_stage/$FLAVOR/$name" "$feed_dir/$name" "$CACHE_NO_STORE"
  done < <(feed_metadata_names)

  ok "更新 feed 已发布：$feed_dir"
}

publish_archive() {
  step "上传版本归档"

  local archive_dir="$OSS_ARCHIVE_ROOT/$VERSION"

  if $BUILD_MAC; then
    upload_oss "$MAC_DMG" "$archive_dir/" "$CACHE_IMMUTABLE"
  fi
  if $BUILD_WIN; then
    upload_oss "$WIN_EXE" "$archive_dir/" "$CACHE_IMMUTABLE"
  fi

  ok "版本归档已上传：$archive_dir"
}

read_back() {
  step "回读固定下载链接"
  if $DRY_RUN; then info "(dry-run 跳过回读)"; return 0; fi

  local failed=0 name url headers code cache size expected
  local files=()
  $BUILD_MAC && files+=("Maduoduo-mac-arm64.dmg")
  $BUILD_WIN && files+=("Maduoduo-win-x64.exe")

  for name in "${files[@]}"; do
    url="$OSS_PUBLIC_BASE/download/$FLAVOR/$name"
    headers="$(curl -fsSI "$url" 2>/dev/null || true)"
    code="$(printf '%s' "$headers" | sed -n 's/^HTTP\/[^ ]* \([0-9][0-9][0-9]\).*/\1/p' | tail -1)"
    cache="$(printf '%s' "$headers" | sed -n 's/^[Cc]ache-[Cc]ontrol: *//p' | tr -d '\r')"
    size="$(printf '%s' "$headers" | sed -n 's/^[Cc]ontent-[Ll]ength: *//p' | tr -d '\r')"
    if [[ "$name" == Maduoduo-mac-arm64.dmg ]]; then expected="$(stat -f '%z' "$MAC_DMG")"; else expected="$(stat -f '%z' "$WIN_EXE")"; fi
    if [[ "$code" == "200" ]]; then
      ok "$name → 200（cache-control: ${cache:-未返回}）"
      if [[ "$cache" != *"no-cache"* && "$cache" != *"no-store"* ]]; then
        warn "$name 的 cache-control 未包含 no-cache/no-store，固定链接覆盖式更新可能被 CDN 缓存"
        failed=1
      fi
      if [[ "$size" != "$expected" ]]; then
        err "$name 大小不符：本地 $expected bytes，线上 ${size:-未知} bytes"
        failed=1
      fi
    else
      err "$name 回读失败（HTTP ${code:-无响应}）：$url"
      failed=1
    fi
  done

  [[ "$failed" -eq 0 ]] || die "固定下载链接回读未全部通过"
}

read_back_feed() {
  step "回读更新 feed"
  if $DRY_RUN; then info "(dry-run 跳过回读)"; return 0; fi

  local failed=0 name url body headers code cache
  local names=()
  $BUILD_MAC && names+=("latest-mac.yml")
  $BUILD_WIN && names+=("latest.yml")

  for name in "${names[@]}"; do
    url="$OSS_PUBLIC_BASE/desktop/stable/$FLAVOR/$name"
    headers="$(curl -fsSI "$url" 2>/dev/null || true)"
    code="$(printf '%s' "$headers" | sed -n 's/^HTTP\/[^ ]* \([0-9][0-9][0-9]\).*/\1/p' | tail -1)"
    cache="$(printf '%s' "$headers" | sed -n 's/^[Cc]ache-[Cc]ontrol: *//p' | tr -d '\r')"
    body="$(curl -fsS "$url" 2>/dev/null || true)"

    if [[ "$code" != "200" ]]; then
      err "$name 回读失败（HTTP ${code:-无响应}）：$url"
      failed=1
      continue
    fi

    ok "$name → 200（cache-control: ${cache:-未返回}）"
    if [[ "$cache" != *"no-store"* ]]; then
      warn "$name 的 cache-control 未包含 no-store，feed 元数据可能被 CDN 缓存"
      failed=1
    fi
    if ! printf '%s' "$body" | grep -qxF "version: $VERSION"; then
      err "$name 线上版本号不是 $VERSION"
      failed=1
    fi
    if ! printf '%s' "$body" | grep -qF 'releaseNotes:'; then
      warn "$name 未带 releaseNotes 字段，更新弹窗将没有更新说明"
      failed=1
    fi
  done

  [[ "$failed" -eq 0 ]] || die "更新 feed 回读未全部通过"
}

read_back_archive() {
  step "回读版本归档"
  if $DRY_RUN; then info "(dry-run 跳过回读)"; return 0; fi

  local failed=0 name url headers code size expected src
  local files=()
  $BUILD_MAC && files+=("$(basename "$MAC_DMG")")
  $BUILD_WIN && files+=("$(basename "$WIN_EXE")")

  for name in "${files[@]}"; do
    if [[ "$name" == "$(basename "$MAC_DMG")" ]]; then src="$MAC_DMG"; else src="$WIN_EXE"; fi
    url="$OSS_PUBLIC_BASE/$VERSION/$name"
    headers="$(curl -fsSI "$url" 2>/dev/null || true)"
    code="$(printf '%s' "$headers" | sed -n 's/^HTTP\/[^ ]* \([0-9][0-9][0-9]\).*/\1/p' | tail -1)"
    size="$(printf '%s' "$headers" | sed -n 's/^[Cc]ontent-[Ll]ength: *//p' | tr -d '\r')"
    expected="$(stat -f '%z' "$src")"

    if [[ "$code" != "200" ]]; then
      err "$name 回读失败（HTTP ${code:-无响应}）：$url"
      failed=1
    elif [[ "$size" != "$expected" ]]; then
      err "$name 大小不符：本地 $expected bytes，线上 ${size:-未知} bytes"
      failed=1
    else
      ok "$name → 200（$size bytes）"
    fi
  done

  [[ "$failed" -eq 0 ]] || die "版本归档回读未全部通过"
}

# ── 主流程 ──────────────────────────────────────────────────────────────────
preflight

if ! $SKIP_BUILD; then
  $BUILD_MAC && build_mac
  $BUILD_WIN && build_win
  $BUILD_LINUX && build_linux
else
  info "跳过构建（--skip-build），直接使用 $DIST_DIR 现有产物"
fi

$BUILD_MAC && verify_mac
$BUILD_WIN && verify_win
$BUILD_LINUX && verify_linux
print_hashes

$DO_PUBLISH        && publish
$DO_PUBLISH_FEED   && publish_feed
$DO_PUBLISH_ARCHIVE && publish_archive

$DO_PUBLISH         && read_back
$DO_PUBLISH_FEED    && read_back_feed
$DO_PUBLISH_ARCHIVE && read_back_archive

step "完成"
ok "版本 ${VERSION}（${FLAVOR}）处理完成"
