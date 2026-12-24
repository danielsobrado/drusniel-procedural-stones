# x.sh name out w h [json]
python3 -c "import json;print(json.dumps(json.load(open('/home/claude/gauntlet/icecave/extra.json'))['$1']))"
