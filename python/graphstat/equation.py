"""User-defined equations for curve fitting (0.14): "Y = expression in X and parameters".

The text is parsed with Python's ast module and only arithmetic, numbers, names and a short list
of math functions are allowed, so nothing else can run.
"""
import ast
import math

import numpy as np

FUNCS = {
    "exp": np.exp, "ln": np.log, "log": np.log10, "log10": np.log10, "log2": np.log2, "sqrt": np.sqrt, "abs": np.abs,
    "sin": np.sin, "cos": np.cos, "tan": np.tan, "asin": np.arcsin, "acos": np.arccos, "atan": np.arctan,
    "sinh": np.sinh, "cosh": np.cosh, "tanh": np.tanh, "min": np.minimum, "max": np.maximum,
}
CONSTS = {"pi": math.pi, "e": math.e}
_OPS = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.USub, ast.UAdd, ast.Mod)


def parse(text):
    """Return (expression source, parameter names in order of appearance)."""
    src = (text or "").strip()
    if "=" in src:
        left, _, right = src.partition("=")
        if left.strip().upper() != "Y":
            raise ValueError('The equation must start with "Y =".')
        src = right.strip()
    if not src:
        raise ValueError("Type an equation, for example Y = Top*X/(K + X).")
    src = src.replace("^", "**")
    try:
        tree = ast.parse(src, mode="eval")
    except SyntaxError as e:
        raise ValueError(f"The equation could not be read near character {e.offset or 0}.") from None
    names = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.Expression, ast.Load)) or isinstance(node, _OPS):
            continue
        if isinstance(node, (ast.BinOp, ast.UnaryOp)):
            if not isinstance(node.op, _OPS):
                raise ValueError("Only + - * / ^ can be used as operators.")
            continue
        if isinstance(node, ast.Constant):
            if not isinstance(node.value, (int, float)) or isinstance(node.value, bool):
                raise ValueError("Only numbers can be written in the equation.")
            continue
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id.lower() not in FUNCS or node.keywords:
                raise ValueError(f"Unknown function. Use: {', '.join(sorted(FUNCS))}.")
            continue
        if isinstance(node, ast.Name):
            continue
        raise ValueError("The equation can hold numbers, X, parameter names, + - * / ^ and functions such as exp() or log().")
    funcs = {n.func.id for n in ast.walk(tree) if isinstance(n, ast.Call)}
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and node.id not in funcs:
            n = node.id
            if n.upper() == "X" or n.lower() in CONSTS:
                continue
            if n.startswith("_"):
                raise ValueError("Parameter names cannot start with _.")
            found.append((node.col_offset, n))
    for _, n in sorted(found):
        if n not in names:
            names.append(n)
    if not names:
        raise ValueError("The equation has no parameters to fit.")
    return src, names


def compile_equation(text):
    """A function f(x, p) for the equation, and its parameter names."""
    src, names = parse(text)
    tree = ast.parse(src, mode="eval")

    class Rename(ast.NodeTransformer):
        def visit_Call(self, node):
            node.func = ast.Name(id="F_" + node.func.id.lower(), ctx=ast.Load())
            node.args = [self.visit(a) for a in node.args]
            return node

        def visit_Name(self, node):
            if node.id.upper() == "X":
                return ast.copy_location(ast.Name(id="X__", ctx=ast.Load()), node)
            if node.id.lower() in CONSTS and node.id not in names:
                return ast.copy_location(ast.Constant(CONSTS[node.id.lower()]), node)
            return ast.copy_location(ast.Subscript(value=ast.Name(id="P__", ctx=ast.Load()), slice=ast.Constant(node.id), ctx=ast.Load()), node)

    tree = ast.fix_missing_locations(Rename().visit(tree))
    code = compile(tree, "<equation>", "eval")
    env = {"__builtins__": {}, **{"F_" + k: v for k, v in FUNCS.items()}}

    def f(x, p):
        with np.errstate(all="ignore"):
            v = eval(code, env, {"X__": np.asarray(x, dtype=float), "P__": p})  # noqa: S307 - ast checked above
        return np.broadcast_to(np.asarray(v, dtype=float), np.shape(x)).astype(float)

    return f, names
