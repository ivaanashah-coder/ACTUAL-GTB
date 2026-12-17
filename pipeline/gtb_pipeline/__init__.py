"""Grand Theft Brookline geographic data pipeline.

Stages (see pipeline/README.md):
  import   -> sources/*  read raw datasets into one in-memory World
  enrich   -> detail.py  tag detail tiers and house sites
  build    -> tiles.py   write streamed world tiles, far LOD, terrain and collision
"""
__version__ = "3.0.0"
