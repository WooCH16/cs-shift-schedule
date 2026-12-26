"""프로그램 아이콘 그리기: 파란 둥근 사각형 + 흰 달력 + 근무 블록 3색 (선임 파랑·일반 하늘·단기 연두).
build/icon.png (512) 와 build/icon.ico (16~256) 를 만든다."""
from PIL import Image, ImageDraw
S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([40, 40, S - 40, S - 40], radius=210, fill=(37, 99, 235))           # 바탕
d.rounded_rectangle([170, 230, S - 170, S - 160], radius=70, fill=(255, 255, 255))      # 달력 종이
d.rounded_rectangle([170, 230, S - 170, 380], radius=70, fill=(219, 234, 254))          # 달력 머리
d.rectangle([170, 320, S - 170, 380], fill=(219, 234, 254))
for x in (330, S - 330 - 44):                                                          # 고리
    d.rounded_rectangle([x, 170, x + 44, 300], radius=22, fill=(255, 255, 255))
    d.rounded_rectangle([x + 8, 178, x + 36, 292], radius=14, fill=(30, 64, 175))
# 근무 블록: 세 줄 기둥 (타임블록 모양)
cols = [(245, (59, 130, 246), 430, 760), (430, (147, 197, 253), 470, 820), (615, (163, 230, 53), 520, 700)]
for x, c, y1, y2 in cols:
    d.rounded_rectangle([x, y1, x + 160, y2], radius=34, fill=c)
img.save("build/icon.png") if False else None
big = img.resize((512, 512), Image.LANCZOS); big.save("build/icon.png")
img.save("build/icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("ok")
