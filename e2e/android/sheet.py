# Puts phone screenshots side by side:  uv run --with pillow e2e/android/sheet.py out.jpg a.png b.png ...
import sys
from PIL import Image
shots = [Image.open(p).convert('RGB').resize((432, 960)) for p in sys.argv[2:]]
sheet = Image.new('RGB', (440 * len(shots), 960), 'white')
for i, shot in enumerate(shots):
    sheet.paste(shot, (440 * i, 0))
sheet.save(sys.argv[1], quality=88)
