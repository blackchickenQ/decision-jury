# -*- coding: utf-8 -*-
"""产品级冒烟测试：证人独立性、同题质询、裁决可执行性。

用法：
    python tests/smoke-product.py
    EVAL_BASE_URL=http://localhost:3001 python tests/smoke-product.py
"""

import json
import os
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor


BASE_URL = os.environ.get("EVAL_BASE_URL", "http://localhost:3000").rstrip("/")
DROP_CHARS = set(" \t\r\n，。！？；：、“”‘’\"'（）()【】[]—-…·,.!?;:")
CASE = {
    "mode": "single",
    "decision": "我想休学一年，全职做一款面向海外用户的 AI 工具",
    "reason": "海外用户付费意愿更高，我也有独立开发能力",
    "constraint": "最多一年和 5 万元",
}


def post(path: str, payload: dict, timeout: int = 70) -> dict:
    request = urllib.request.Request(
        f"{BASE_URL}{path}",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "User-Agent": "decision-jury-product-smoke/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def assert_product_contract(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def normalize(text: str) -> str:
    return "".join(char for char in text if char not in DROP_CHARS)


def main() -> None:
    started = time.time()
    search = post("/api/search", {"query": CASE["decision"], "caseFile": CASE})
    witnesses = search.get("witnesses") or []
    assert_product_contract(len(witnesses) == 3, f"证人应为 3 席，实际 {len(witnesses)}")
    authors = [witness.get("tag", "") for witness in witnesses]
    assert_product_contract(len(set(authors)) == 3, f"证人作者重复：{authors}")

    question = "你的经历中，哪个事实最能说明这个决定的关键风险？"

    def debate(witness: dict) -> dict:
        return post(
            "/api/debate",
            {
                "witness": witness,
                "userMessage": question,
                "caseFile": CASE,
                "strategy": "证据追问",
                "history": [],
                "round": 1,
            },
        )

    with ThreadPoolExecutor(max_workers=3) as executor:
        results = list(executor.map(debate, witnesses))

    accepted = [
        (witness, result)
        for witness, result in zip(witnesses, results)
        if result.get("coverage") in {"direct", "partial"} and result.get("evidenceQuote")
    ]
    for witness, result in accepted:
        source = normalize(witness.get("content") or witness.get("quote") or "")
        quote = normalize(result["evidenceQuote"])
        assert_product_contract(quote in source, f"引用不在原文中：{quote[:40]}")

    insights = [
        {
            "text": result.get("takeaway") or "该证词提供了一条可核对的风险线索",
            "witness": witness["name"],
            "round": 1,
            "evidenceQuote": result["evidenceQuote"],
        }
        for witness, result in accepted
    ]
    verdict = post(
        "/api/verdict",
        {
            "caseFile": CASE,
            "witnesses": witnesses,
            "messages": [],
            "insights": insights,
        },
    )
    action = str(verdict.get("action") or "")
    metric = str(verdict.get("successMetric") or "")
    stop = str(verdict.get("stopCondition") or "")
    steps = verdict.get("experimentSteps") or []
    conditions = verdict.get("conditions") or []

    assert_product_contract(bool(action and metric and stop), "裁决缺少动作、指标或停止条件")
    assert_product_contract(len(steps) == 3, f"实验步骤应为 3 步，实际 {len(steps)}")
    assert_product_contract(len(conditions) == 3, f"执行条件应为 3 条，实际 {len(conditions)}")
    action_numbers = [int(n) for n in re.findall(r"(\d+)\s*(?:位|名|个|人)", action)]
    assert_product_contract(action_numbers, f"最小动作缺少样本数量：{action}")
    assert_product_contract(str(action_numbers[0]) in metric, "通过指标没有复用最小动作的样本数")
    assert_product_contract("7" in action and "天" in action, f"最小动作不是 7 天实验：{action}")

    print(
        json.dumps(
            {
                "status": "passed",
                "elapsed_seconds": round(time.time() - started, 1),
                "unique_authors": len(set(authors)),
                "accepted_debates": len(accepted),
                "verdict": verdict.get("verdict"),
                "action": action,
                "metric": metric,
                "stop": stop,
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
