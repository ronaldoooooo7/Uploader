from datetime import date


def parse_date(value):
    """Read an optional date filter in YYYY-MM-DD format."""
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        return None
