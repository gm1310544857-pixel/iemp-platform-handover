import argparse
from getpass import getpass
import os
from pathlib import Path

from .auth import put_user
from .db import make_engine, migrate
from .projects import upgrade_saved_results
from .seed import SEED_PATH, load_seed

def main():
    parser = argparse.ArgumentParser(description="燃油箱标准工时管理系统初始化")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("migrate", help="运行数据库迁移")
    seed = commands.add_parser("seed", help="初始化标准工时及样例项目")
    seed.add_argument("--file", type=Path, default=SEED_PATH)
    user = commands.add_parser("user", help="创建账号或重置账号密码")
    user.add_argument("username")
    user.add_argument("--role", choices=("ADMIN", "READER"), default="ADMIN")
    init = commands.add_parser("init", help="迁移并导入样例，可从环境创建初始管理员")
    init.add_argument("--without-seed", action="store_true")
    args = parser.parse_args()
    engine = make_engine()
    migrate(engine)
    upgrade_saved_results(engine)
    if args.command == "init":
        if not args.without_seed and SEED_PATH.exists():
            load_seed(engine)
        username, password = os.getenv("ADMIN_USERNAME"), os.getenv("ADMIN_PASSWORD")
        if bool(username) != bool(password):
            parser.error("请同时设置 ADMIN_USERNAME 和 ADMIN_PASSWORD")
        if username and password:
            put_user(engine, username, password, "ADMIN", create_only=True)
    elif args.command == "seed":
        load_seed(engine, args.file)
    elif args.command == "user":
        password = getpass("密码（至少 10 位）: ")
        if password != getpass("确认密码: "):
            parser.error("两次输入的密码不一致")
        try:
            put_user(engine, args.username, password, args.role)
        except ValueError as error:
            parser.error(str(error))
    print("操作完成")

if __name__ == "__main__":
    main()

