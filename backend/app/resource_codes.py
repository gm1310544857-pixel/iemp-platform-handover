import re

def is_robot_code(code):
    return code.upper().startswith("RB")

def numbered_kind(code):
    if re.fullmatch(r"OP\d+", code, re.IGNORECASE):
        return "OPERATOR"
    if re.fullmatch(r"M\d+", code, re.IGNORECASE):
        return "MACHINE"
    return None

