"""Readers that need pandas (0.16): SAS .sas7bdat files. The bytes arrive base64-encoded."""
import base64
import io
import math



def _cell(v):
    import pandas as pd

    if v is None:
        return ""
    if isinstance(v, float):
        if math.isnan(v):
            return ""
        if v.is_integer() and abs(v) < 1e15:
            return str(int(v))
        return repr(float(f"{v:.15g}"))
    if isinstance(v, bytes):
        v = v.decode("latin-1")
    if isinstance(v, pd.Timestamp):
        if pd.isna(v):
            return ""
        return v.strftime("%Y-%m-%d") if v == v.normalize() else v.strftime("%Y-%m-%d %H:%M:%S")
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return str(v).rstrip()


def run_read_sas(data, params):
    import pandas as pd

    raw = base64.b64decode(params["b64"])
    try:
        df = pd.read_sas(io.BytesIO(raw), format="sas7bdat", encoding="infer")
    except Exception as e:  # noqa: BLE001 - report any reader failure in words
        raise ValueError(f"This SAS file could not be read: {e}") from e
    grid = [[str(c) for c in df.columns]]
    for row in df.itertuples(index=False, name=None):
        grid.append([_cell(v) for v in row])
    return {"tabs": [], "values": {"grid": grid}}
