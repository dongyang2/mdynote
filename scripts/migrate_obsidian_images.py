#!/usr/bin/env python3
"""把 Obsidian 图片链接迁移成标准 Markdown，并建立 .mdynote/sync/images.json。

特点：
  - 只用 Python 标准库，完全离线。
  - 自动发现图片目录：img / images / figure / figures / assets / attachments / 附件 / 图片，
    也可以手动 --source-dir 指定多个目录。
  - 图片统一移动到 .img/<YYYY>/<原文件名>，同名冲突追加 (1)(2)；同名同内容会合并。
  - 支持 ![[name.png]]、![[name.png|alt]]、转义形式 !\\[\\[name.png\\]\\]，
    以及标准 Markdown 本地图片链接。
  - 远程 http(s)://、data: 链接保持原样。
  - 代码围栏内容不改写。
  - 默认 dry-run；--apply 才移动图片、改写笔记、写配置，并先备份。

用法：
  python3 scripts/migrate_obsidian_images.py --root /path/to/vault
  python3 scripts/migrate_obsidian_images.py --root /path/to/vault --apply
  python3 scripts/migrate_obsidian_images.py --root /path/to/vault \\
      --source-dir 电子产品/figures --source-dir img --source-dir 论文/figures

Windows 下建议用 Windows Python 运行（避免 WSL 对非工作区盘符的写入限制）：
  D:\\miniconda3\\python.exe scripts\\migrate_obsidian_images.py --root F:\\下载\\notes_test --apply
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Iterable
from urllib.parse import unquote

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".avif"}
SKIP_DIRS = {".mdynote", ".mnote", ".img", ".git", ".obsidian", "node_modules", "target"}
SOURCE_DIR_NAMES = {
    "img",
    "images",
    "image",
    "figure",
    "figures",
    "assets",
    "attachments",
    "attachment",
    "附件",
    "图片",
}

WIKI_NORMAL = re.compile(r"!\[\[([^\]|]+?)(?:\|([^\]]*?))?\]\]")
WIKI_ESCAPED = re.compile(r"!\\\[\\\[([^\]\\|]+?)(?:\|([^\]]*?))?\\\]\\\]")
STANDARD_IMAGE = re.compile(r'!\[([^\]]*)\]\(\s*(?:<([^>]*)>|([^)\s]+))(\s+"[^"]*")?\s*\)')
FENCED_CODE = re.compile(r"(```.*?```|~~~.*?~~~)", re.S)


@dataclass
class ImageInfo:
    source: Path
    rel: str
    name: str
    sha: str
    year: int
    in_target: bool


@dataclass
class MovePlan:
    source: Path
    target: Path
    merge: bool
    info: ImageInfo


@dataclass
class NoteChange:
    path: Path
    rel: str
    before: str
    after: str
    wiki: int = 0
    standard: int = 0


@dataclass
class Migration:
    root: Path
    source_dirs: list[str]
    target_dir: str
    excluded_dirs: list[str] = field(default_factory=list)
    infos: list[ImageInfo] = field(default_factory=list)
    plans: dict[Path, MovePlan] = field(default_factory=dict)
    refs: dict[Path, dict[str, str]] = field(default_factory=lambda: defaultdict(dict))
    changes: list[NoteChange] = field(default_factory=list)
    unresolved: list[tuple[str, int, str]] = field(default_factory=list)
    target_sha: dict[Path, str] = field(default_factory=dict)

    def rel(self, path: Path) -> str:
        return path.relative_to(self.root).as_posix()

    def is_in_source(self, rel: str) -> bool:
        return any(rel == source or rel.startswith(source + "/") for source in self.source_dirs)

    def is_in_target(self, rel: str) -> bool:
        return rel == self.target_dir or rel.startswith(self.target_dir + "/")

    def is_excluded(self, rel: str) -> bool:
        return any(
            rel == excluded or rel.startswith(excluded + "/")
            for excluded in self.excluded_dirs
        )

    def prefer_source(self, info: ImageInfo, note: Path) -> tuple[int, int, str]:
        """同名图片时，优先离当前笔记最近的源目录。"""
        try:
            note_dir = note.parent.relative_to(self.root).as_posix()
        except ValueError:
            note_dir = ""
        if note_dir == ".":
            note_dir = ""
        best: tuple[int, int, str] | None = None
        for source in self.source_dirs:
            if info.rel.startswith(source + "/"):
                common = common_prefix_len(note_dir, source)
                score = (0, -common, info.rel)
                if best is None or score < best:
                    best = score
        if best is not None:
            return best
        if not info.in_target:
            return (1, 0, info.rel)
        return (2, 0, info.rel)

    def plan_for(self, info: ImageInfo) -> Path:
        if info.in_target:
            return info.source
        if info.source not in self.plans:
            target, merge = self.choose_target(info)
            self.plans[info.source] = MovePlan(info.source, target, merge, info)
        return self.plans[info.source].target

    def choose_target(self, info: ImageInfo) -> tuple[Path, bool]:
        target_dir = self.root / self.target_dir / str(info.year)
        target = target_dir / info.name
        existing_sha = None
        if target.exists():
            existing_sha = sha256_file(target)
        elif target in self.target_sha:
            existing_sha = self.target_sha[target]
        if existing_sha == info.sha:
            return target, True
        if existing_sha is not None:
            stem = target.stem
            suffix = target.suffix
            index = 1
            while True:
                candidate = target_dir / f"{stem} ({index}){suffix}"
                candidate_sha = (
                    sha256_file(candidate)
                    if candidate.exists()
                    else self.target_sha.get(candidate)
                )
                if candidate_sha is None:
                    target = candidate
                    break
                if candidate_sha == info.sha:
                    return candidate, True
                index += 1
        self.target_sha[target] = info.sha
        return target, False


def common_prefix_len(left: str, right: str) -> int:
    left_parts = Path(left).parts if left else ()
    right_parts = Path(right).parts if right else ()
    count = 0
    for left_part, right_part in zip(left_parts, right_parts):
        if left_part != right_part:
            break
        count += 1
    return count


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_text(path: Path) -> str:
    with path.open("r", encoding="utf-8", errors="replace", newline="") as handle:
        return handle.read()


def write_text(path: Path, text: str) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        handle.write(text)


def encode_link(path: str) -> str:
    """ASCII 特殊字符百分号编码，中文保持可读，与 Rust 端一致。"""
    result: list[str] = []
    for ch in path:
        if ord(ch) > 127:
            result.append(ch)
        elif ch.isalnum() or ch in "/.-_~":
            result.append(ch)
        else:
            result.append(f"%{ord(ch):02X}")
    return "".join(result)


def is_image(path: Path) -> bool:
    return path.suffix.lower() in IMAGE_EXTS


def is_external(src: str) -> bool:
    lower = src.lower()
    return (
        lower.startswith(("http://", "https://", "data:", "blob:", "asset:", "file:"))
        or src.startswith("//")
    )


def year_of(path: Path) -> int:
    try:
        year = datetime.fromtimestamp(path.stat().st_mtime).year
    except OSError:
        year = datetime.now().year
    if 1970 <= year <= 9999:
        return year
    return datetime.now().year


def is_hidden_part(part: str) -> bool:
    return part.startswith(".") and part not in {".", ".."}


def walk_images(root: Path, target_dir: str) -> Iterable[tuple[Path, bool]]:
    target_prefix = target_dir.rstrip("/") + "/"
    for path in root.rglob("*"):
        if not path.is_file() or not is_image(path):
            continue
        try:
            rel = path.relative_to(root).as_posix()
        except ValueError:
            continue
        if rel.startswith(target_prefix):
            yield path, True
            continue
        parts = Path(rel).parts
        if any(
            part in SKIP_DIRS or is_hidden_part(part) for part in parts[:-1]
        ):
            continue
        yield path, False


def scan_infos(migration: Migration) -> None:
    seen: set[Path] = set()
    for path, in_target in walk_images(migration.root, migration.target_dir):
        if path in seen:
            continue
        seen.add(path)
        migration.infos.append(
            ImageInfo(
                source=path,
                rel=migration.rel(path),
                name=path.name,
                sha=sha256_file(path),
                year=year_of(path),
                in_target=in_target,
            )
        )


def detect_source_dirs(root: Path, target_dir: str) -> list[str]:
    found: list[Path] = []
    for path in root.rglob("*"):
        if not path.is_dir():
            continue
        try:
            rel = path.relative_to(root)
        except ValueError:
            continue
        parts = rel.parts
        if any(part in SKIP_DIRS or is_hidden_part(part) for part in parts):
            continue
        if path.name.lower() in SOURCE_DIR_NAMES:
            found.append(rel)
    return prune_source_dirs([path.as_posix() for path in found])


def normalize_relative_dirs(root: Path, values: Iterable[str]) -> list[str]:
    result: list[str] = []
    for value in values:
        value = value.strip()
        if not value:
            continue
        candidate = (root / value).resolve()
        try:
            rel = candidate.relative_to(root)
        except ValueError:
            print(f"跳过不在笔记区内的目录：{value}", file=sys.stderr)
            continue
        result.append(rel.as_posix())
    return sorted(set(result))


def normalize_source_dirs(root: Path, values: Iterable[str]) -> list[str]:
    result: list[Path] = []
    for value in values:
        value = value.strip()
        if not value:
            continue
        candidate = (root / value).resolve()
        try:
            rel = candidate.relative_to(root)
        except ValueError:
            print(f"跳过不在笔记区内的源目录：{value}", file=sys.stderr)
            continue
        if not candidate.is_dir():
            print(f"跳过不存在的源目录：{rel.as_posix()}", file=sys.stderr)
            continue
        result.append(rel)
    return prune_source_dirs([path.as_posix() for path in result])


def prune_source_dirs(values: Iterable[str]) -> list[str]:
    """去掉被其他源目录包含的嵌套目录，避免重复移动。"""
    unique = sorted(set(values), key=lambda value: (value.count("/"), value))
    result: list[str] = []
    for value in unique:
        if any(value == parent or value.startswith(parent + "/") for parent in result):
            continue
        result.append(value)
    return sorted(result)


def resolve_wiki_target(
    migration: Migration, target: str, note: Path
) -> ImageInfo | None:
    target = unquote(target.strip()).replace("\\", "/")
    target = target[2:] if target.startswith("./") else target
    if not target or is_external(target):
        return None
    exact = next((info for info in migration.infos if info.rel == target), None)
    if exact is not None:
        return None if migration.is_excluded(exact.rel) else exact
    candidates = [
        info
        for info in migration.infos
        if (info.rel.endswith("/" + target) or info.name == target)
        and not migration.is_excluded(info.rel)
    ]
    if not candidates:
        return None
    candidates.sort(key=lambda info: migration.prefer_source(info, note))
    return candidates[0]


def resolve_local_src(
    migration: Migration, note: Path, src: str
) -> ImageInfo | None:
    src = unquote(src.strip()).replace("\\", "/")
    if not src or is_external(src) or src.startswith("#"):
        return None
    if src.startswith("/"):
        absolute = migration.root / src.lstrip("/")
    else:
        absolute = (note.parent / src).resolve()
    try:
        absolute.relative_to(migration.root)
    except ValueError:
        return None
    if not absolute.is_file() or not is_image(absolute):
        return None
    rel = absolute.relative_to(migration.root).as_posix()
    if migration.is_excluded(rel):
        return None
    for info in migration.infos:
        if info.source == absolute or info.rel == rel:
            return info
    info = ImageInfo(
        source=absolute,
        rel=rel,
        name=absolute.name,
        sha=sha256_file(absolute),
        year=year_of(absolute),
        in_target=migration.is_in_target(rel),
    )
    migration.infos.append(info)
    return info


def relative_link(migration: Migration, note: Path, target: Path) -> str:
    rel = os.path.relpath(target, note.parent)
    return encode_link(Path(rel).as_posix())


def wikiname_alt(alt: str | None) -> str:
    if not alt:
        return ""
    alt = alt.strip()
    if re.fullmatch(r"\d+(x\d+)?", alt):
        return ""
    return alt


def transform_outside_fences(text: str, transform) -> str:
    parts = FENCED_CODE.split(text)
    return "".join(
        part if index % 2 else transform(part) for index, part in enumerate(parts)
    )


def process_note(migration: Migration, note: Path) -> None:
    before = read_text(note)
    note_rel = migration.rel(note)
    counters = {"wiki": 0, "standard": 0}
    unresolved: list[tuple[str, int, str]] = []

    def convert_wiki(match: re.Match[str]) -> str:
        target = match.group(1).strip()
        alt = wikiname_alt(match.group(2))
        info = resolve_wiki_target(migration, target, note)
        if not info:
            line = before[: match.start()].count("\n") + 1
            unresolved.append((note_rel, line, match.group(0)))
            return match.group(0)
        target_path = migration.plan_for(info)
        link = relative_link(migration, note, target_path)
        migration.refs[target_path][note_rel] = link
        counters["wiki"] += 1
        return f"![{alt}]({link})"

    def convert_standard(match: re.Match[str]) -> str:
        alt = match.group(1)
        src = match.group(2) or match.group(3) or ""
        title = match.group(4) or ""
        info = resolve_local_src(migration, note, src)
        if not info:
            return match.group(0)
        target_path = migration.plan_for(info)
        link = relative_link(migration, note, target_path)
        migration.refs[target_path][note_rel] = link
        replacement = f"![{alt}]({link}{title})"
        if replacement != match.group(0):
            counters["standard"] += 1
        return replacement

    def transform(part: str) -> str:
        part = STANDARD_IMAGE.sub(convert_standard, part)
        part = WIKI_ESCAPED.sub(convert_wiki, part)
        part = WIKI_NORMAL.sub(convert_wiki, part)
        return part

    after = transform_outside_fences(before, transform)
    migration.unresolved.extend(unresolved)
    if after != before:
        migration.changes.append(
            NoteChange(
                path=note,
                rel=note_rel,
                before=before,
                after=after,
                wiki=counters["wiki"],
                standard=counters["standard"],
            )
        )


def iter_notes(root: Path, target_dir: str) -> Iterable[Path]:
    target_prefix = target_dir.rstrip("/") + "/"
    for path in root.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in {".md", ".markdown"}:
            continue
        try:
            rel = path.relative_to(root).as_posix()
        except ValueError:
            continue
        if rel.startswith(target_prefix):
            continue
        parts = Path(rel).parts
        if any(
            part in SKIP_DIRS or is_hidden_part(part) for part in parts[:-1]
        ):
            continue
        yield path


def build_config(migration: Migration) -> dict:
    records: dict[str, dict] = {}
    for info in migration.infos:
        if info.source in migration.plans:
            target = migration.plans[info.source].target
        elif info.in_target:
            target = info.source
        else:
            continue
        rel = migration.rel(target)
        references = [
            {"note": note, "link": link}
            for note, link in sorted(migration.refs.get(target, {}).items())
        ]
        records[rel] = {
            "id": sha256_file(target) if target.exists() else info.sha,
            "filename": target.name,
            "path": rel,
            "references": references,
        }
    for plan in migration.plans.values():
        rel = migration.rel(plan.target)
        if rel in records:
            continue
        references = [
            {"note": note, "link": link}
            for note, link in sorted(migration.refs.get(plan.target, {}).items())
        ]
        records[rel] = {
            "id": plan.info.sha,
            "filename": plan.target.name,
            "path": rel,
            "references": references,
        }
    return {
        "version": 1,
        "update": int(datetime.now().timestamp() * 1000),
        "images": [records[key] for key in sorted(records)],
    }


def print_plan(migration: Migration, config: dict) -> None:
    moves = [plan for plan in migration.plans.values() if not plan.merge]
    merges = [plan for plan in migration.plans.values() if plan.merge]
    print(f"笔记区：{migration.root}")
    print(f"图片源目录：{', '.join(migration.source_dirs) if migration.source_dirs else '（未检测到）'}")
    if migration.excluded_dirs:
        print(f"排除目录：{', '.join(migration.excluded_dirs)}")
    print(f"目标目录：{migration.target_dir}/<年份>/<原文件名>")
    print(f"扫描到图片：{len(migration.infos)}（含目标目录）")
    print(f"计划移动：{len(moves)}，同内容合并：{len(merges)}")
    print(f"需要改写笔记：{len(migration.changes)}")
    print(f"wiki 链接转换：{sum(change.wiki for change in migration.changes)}")
    print(f"标准 Markdown 链接改写：{sum(change.standard for change in migration.changes)}")
    print(f"未解析 wiki 链接：{len(migration.unresolved)}")
    print(f"索引记录：{len(config['images'])}")

    per_source: dict[str, int] = defaultdict(int)
    for plan in migration.plans.values():
        source = next(
            (
                item
                for item in migration.source_dirs
                if plan.info.rel.startswith(item + "/")
            ),
            "其他",
        )
        per_source[source] += 1
    if per_source:
        print("\n按源目录：")
        for source in sorted(per_source):
            print(f"  {source}: {per_source[source]} 张")

    if migration.unresolved:
        print("\n未解析（保持原样）：")
        for note, line, raw in migration.unresolved[:20]:
            print(f"  {note}:{line}: {raw}")
        if len(migration.unresolved) > 20:
            print(f"  ... 其余 {len(migration.unresolved) - 20} 条")

    sample = next((change for change in migration.changes if change.wiki), None)
    if sample:
        old_line = next(
            (line for line in sample.before.splitlines() if "![" in line), None
        )
        new_line = next(
            (line for line in sample.after.splitlines() if "![" in line), None
        )
        if old_line and new_line:
            print("\n示例：")
            print(f"  {sample.rel}")
            print(f"  旧：{old_line[:200]}")
            print(f"  新：{new_line[:200]}")

    if migration.changes:
        print("\n修改的笔记：")
        for change in migration.changes[:20]:
            print(f"  {change.rel}")
        if len(migration.changes) > 20:
            print(f"  ... 其余 {len(migration.changes) - 20} 篇")


def obsidian_running() -> bool:
    """尽量避免 Obsidian 把打开笔记的旧缓存写回磁盘。"""
    try:
        if os.name == "nt":
            result = subprocess.run(
                ["tasklist", "/FI", "IMAGENAME eq Obsidian.exe"],
                capture_output=True,
                text=True,
                errors="ignore",
            )
            return "Obsidian.exe" in (result.stdout or "")
        result = subprocess.run(
            ["pgrep", "-x", "Obsidian"],
            capture_output=True,
            text=True,
            errors="ignore",
        )
        if result.returncode == 0 and (result.stdout or "").strip():
            return True
        result = subprocess.run(
            ["pgrep", "-x", "obsidian"],
            capture_output=True,
            text=True,
            errors="ignore",
        )
        return result.returncode == 0 and bool((result.stdout or "").strip())
    except Exception:
        return False


def count_wiki_outside_fences(text: str) -> int:
    total = 0

    def count(part: str) -> str:
        nonlocal total
        total += len(WIKI_NORMAL.findall(part)) + len(WIKI_ESCAPED.findall(part))
        return part

    transform_outside_fences(text, count)
    return total


def count_remaining_wiki_links(root: Path, target_dir: str) -> tuple[int, list[tuple[str, int]]]:
    total = 0
    offenders: list[tuple[str, int]] = []
    for note in iter_notes(root, target_dir):
        count = count_wiki_outside_fences(read_text(note))
        if count:
            total += count
            offenders.append((note.relative_to(root).as_posix(), count))
    return total, offenders


def verify_after_apply(migration: Migration) -> None:
    overwritten = [
        change.rel
        for change in migration.changes
        if read_text(change.path) != change.after
    ]
    if overwritten:
        print("\n警告：以下笔记写入后内容又变了，可能被 Obsidian/编辑器覆盖：")
        for rel in overwritten[:10]:
            print(f"  {rel}")
        if len(overwritten) > 10:
            print(f"  ... 其余 {len(overwritten) - 10} 篇")
    total, offenders = count_remaining_wiki_links(migration.root, migration.target_dir)
    expected = len(migration.unresolved)
    if total > expected:
        print(
            f"\n警告：应用后仍检测到 {total} 个 wiki 图片链接"
            f"（预期未解析 {expected} 个）。"
        )
        print("通常是 Obsidian/编辑器仍在运行，把旧内容写回了磁盘。")
        print("请关闭 Obsidian/编辑器后重新运行 --apply。")
        for rel, count in offenders[:10]:
            print(f"  {rel}: {count} 个")
        if len(offenders) > 10:
            print(f"  ... 其余 {len(offenders) - 10} 篇")
    else:
        print("\n校验：应用后没有额外的 wiki 图片链接。")


def apply_migration(migration: Migration, config: dict) -> Path:
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = (
        migration.root
        / ".mdynote"
        / "local"
        / "backup"
        / f"image-migration-{stamp}"
    )
    notes_backup = backup / "notes"
    notes_backup.mkdir(parents=True, exist_ok=True)
    plan = {
        "created": datetime.now().isoformat(timespec="seconds"),
        "root": str(migration.root),
        "sourceDirs": migration.source_dirs,
        "targetDir": migration.target_dir,
        "moves": [
            {
                "from": migration.rel(move.source),
                "to": migration.rel(move.target),
                "merge": move.merge,
            }
            for move in migration.plans.values()
        ],
        "notes": [change.rel for change in migration.changes],
    }
    (backup / "plan.json").write_text(
        json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    config_path = migration.root / ".mdynote" / "sync" / "images.json"
    if config_path.exists():
        shutil.copy2(config_path, backup / "images.json.before")

    for change in migration.changes:
        destination = notes_backup / Path(change.rel)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(change.path, destination)

    for move in migration.plans.values():
        if move.merge:
            move.source.unlink()
            continue
        move.target.parent.mkdir(parents=True, exist_ok=True)
        if move.target.exists():
            raise RuntimeError(f"目标已存在：{move.target}")
        shutil.move(str(move.source), str(move.target))

    for change in migration.changes:
        write_text(change.path, change.after)

    config_path.parent.mkdir(parents=True, exist_ok=True)
    temp = config_path.with_name(f".images.json.{stamp}.tmp")
    temp.write_text(
        json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    if config_path.exists():
        config_path.unlink()
    temp.replace(config_path)
    return backup


def main() -> int:
    parser = argparse.ArgumentParser(
        description="离线迁移 Obsidian 图片链接到标准 Markdown 和 .img 目录。"
    )
    parser.add_argument("--root", required=True, help="笔记区根目录（vault）")
    parser.add_argument(
        "--source-dir",
        action="append",
        default=[],
        help="图片源目录，可重复；不传则自动检测 img/figures/figure/images/assets 等",
    )
    parser.add_argument(
        "--source-dirs",
        default="",
        help="逗号分隔的图片源目录；和 --source-dir 等价",
    )
    parser.add_argument(
        "--figure-dir",
        default=None,
        help="兼容旧参数，等价于 --source-dir",
    )
    parser.add_argument(
        "--exclude-dir",
        action="append",
        default=[],
        help="不迁移的目录（相对笔记区），可重复；其中的图片链接保持原样",
    )
    parser.add_argument(
        "--target-dir",
        default=".img",
        help="目标目录（相对笔记区，默认 .img）",
    )
    parser.add_argument(
        "--year",
        type=int,
        default=0,
        help="强制使用某个年份目录；默认按图片修改时间",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="实际移动图片、改写笔记、写配置（默认 dry-run）",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="检测到 Obsidian 仍在运行时也强制执行（不推荐）",
    )
    args = parser.parse_args()

    root = Path(args.root).expanduser().resolve()
    if not root.is_dir():
        print(f"笔记区不存在：{root}", file=sys.stderr)
        return 1

    target_dir = args.target_dir.strip().strip("/\\")
    if not target_dir or target_dir == ".":
        print("目标目录不能为空，也不能是笔记区根目录", file=sys.stderr)
        return 1
    target_parts = Path(target_dir).parts
    if Path(target_dir).is_absolute() or ".." in target_parts:
        print("目标目录必须是笔记区内的相对路径", file=sys.stderr)
        return 1
    target_dir = Path(target_dir).as_posix()

    values: list[str] = list(args.source_dir)
    if args.source_dirs:
        values.extend(
            value.strip() for value in args.source_dirs.split(",") if value.strip()
        )
    if args.figure_dir:
        values.append(args.figure_dir)

    excluded_dirs = normalize_relative_dirs(root, args.exclude_dir)
    if values:
        source_dirs = normalize_source_dirs(root, values)
    else:
        source_dirs = detect_source_dirs(root, target_dir)
        if source_dirs:
            print(f"自动检测到图片源目录：{', '.join(source_dirs)}")
        else:
            print(
                "未检测到 img/figures/figure 等图片目录；"
                "可以用 --source-dir 手动指定。",
                file=sys.stderr,
            )

    # 目标目录本身不再作为源目录。
    source_dirs = [
        item
        for item in source_dirs
        if item != target_dir and not item.startswith(target_dir + "/")
    ]
    # 排除目录既不作为源目录，也不移动其中被引用的图片。
    source_dirs = [
        item
        for item in source_dirs
        if not any(
            item == excluded or item.startswith(excluded + "/")
            for excluded in excluded_dirs
        )
    ]

    migration = Migration(
        root=root,
        source_dirs=source_dirs,
        target_dir=target_dir,
        excluded_dirs=excluded_dirs,
    )
    scan_infos(migration)
    if args.year:
        for info in migration.infos:
            info.year = args.year

    # 源目录里的图片全部归档，即使当前没有被引用。
    for info in migration.infos:
        if info.in_target:
            continue
        if migration.is_in_source(info.rel) and not migration.is_excluded(info.rel):
            migration.plan_for(info)

    for note in sorted(iter_notes(root, target_dir)):
        process_note(migration, note)

    config = build_config(migration)
    print_plan(migration, config)
    if not args.apply:
        print("\n这是 dry-run；确认后加 --apply 执行。")
        return 0

    if obsidian_running() and not args.force:
        print(
            "检测到 Obsidian 正在运行。请先关闭 Obsidian，再重新执行 --apply；"
            "否则它可能把当前打开笔记的旧内容写回。",
            file=sys.stderr,
        )
        print("确认要强制执行可加 --force。", file=sys.stderr)
        return 1

    print("\n提醒：--apply 前请关闭 Obsidian/编辑器；否则它可能把旧内容写回。")
    backup = apply_migration(migration, config)
    verify_after_apply(migration)
    print(f"\n已迁移。备份：{backup}")
    print("如果客户端正在运行，请重启客户端以重新加载笔记和图片索引。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
