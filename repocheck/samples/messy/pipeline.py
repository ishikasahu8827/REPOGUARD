# Pipeline script
def transform(rows):
    return [row.strip() for row in rows if row.strip()]
