import pandas as pd
import os

# 78 个名字：26 字母 × 男/女/中性，不含角色备注
data = [
    ("A", "Albedo", "Amber", "Ash"),
    ("B", "Bennett", "Bella", "Blair"),
    ("C", "Caleb", "Candace", "Casey"),
    ("D", "Diluc", "Daisy", "Dana"),
    ("E", "Ethan", "Eula", "Ellis"),
    ("F", "Felix", "Fischl", "Finley"),
    ("G", "Gabriel", "Ganyu", "Gray"),
    ("H", "Heizou", "Hazel", "Harper"),
    ("I", "Itto", "Iris", "Indie"),
    ("J", "James", "Jean", "Jordan"),
    ("K", "Kaeya", "Kate", "Kai"),
    ("L", "Liam", "Lisa", "Logan"),
    ("M", "Mason", "Mona", "Morgan"),
    ("N", "Noah", "Nahida", "Noel"),
    ("O", "Oliver", "Olivia", "Oakley"),
    ("P", "Peter", "Paimon", "Parker"),
    ("Q", "Quentin", "Qiqi", "Quinn"),
    ("R", "Ryan", "Rosaria", "Riley"),
    ("S", "Samuel", "Sucrose", "Sky"),
    ("T", "Thoma", "Tara", "Taylor"),
    ("U", "Ulysses", "Uma", "Unity"),
    ("V", "Venti", "Violet", "Vesper"),
    ("W", "Wriothesley", "Willow", "Wren"),
    ("X", "Xavier", "Xiangling", "Xan"),
    ("Y", "Yuri", "Yanfei", "Yuki"),
    ("Z", "Zhongli", "Zoe", "Zen"),
]

df = pd.DataFrame(data, columns=["字母", "男性", "女性", "中性"])

# 校验：总数、去重、首字母
all_names = [n for row in data for n in row[1:]]
print("总名字数:", len(all_names))
print("去重后数量:", len(set(all_names)))
print("首字母是否匹配:", all(n[0].upper() == row[0] for row in data for n in row[1:]))

# 依次尝试可写路径
candidates = [
    "/mnt/data/78_english_names.xlsx",
    os.path.join(os.getcwd(), "78_english_names.xlsx"),
    "/tmp/78_english_names.xlsx",
]
saved = None
for p in candidates:
    try:
        d = os.path.dirname(p)
        if d and not os.path.exists(d):
            os.makedirs(d, exist_ok=True)
        df.to_excel(p, index=False, sheet_name="Names")
        saved = p
        break
    except Exception as e:
        print("路径失败:", p, "->", repr(e))

print("已保存:", saved)
print(df.head(3).to_string())
