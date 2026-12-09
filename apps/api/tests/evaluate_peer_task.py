"""Opt-in Gemini integration smoke using synthetic inputs and no managed writes."""
import asyncio
import json
from uuid import UUID

from app.core.config import Settings
from app.core.errors import ApiError
from app.routers.peer import Feedback, generate_task
from app.services.ai import AI


class SyntheticExchangeStore:
    async def rpc(self, _operation, **params):
        if params["p_action"] == "task_claim":
            return {
                "id": "synthetic-task",
                "lease": "synthetic-lease",
                "claimed": True,
                "project_id": "synthetic-project",
                "feedback_id": "synthetic-feedback",
                "project": {
                    "title": "Retail demand forecasting",
                    "description": (
                        "Forecast demand for the next period is 120 units. Current stock is "
                        "40 units. Compare ordering 80 units with ordering 100 units."
                    ),
                    "methods": "Historical sales were used to estimate expected demand.",
                    "goals": "Practise commercial reasoning and inventory decisions.",
                },
                "feedback": (
                    "How would you choose an order size that balances shortages and holding "
                    "costs when actual demand differs from forecast?"
                ),
            }
        if brief := params["p_data"].get("brief"):
            print(json.dumps(brief, ensure_ascii=True), flush=True)
        return {"ok": True}


async def main():
    settings = Settings()
    if settings.ai_provider != "gemini":
        raise SystemExit("Select the configured Gemini project before running this smoke.")
    ai = AI(settings, "synthetic-peer-task-smoke")
    try:
        await generate_task(
            Feedback(exchange_id=UUID(int=1), message_id=UUID(int=2)),
            SyntheticExchangeStore(),
            ai,
        )
    except ApiError as error:
        raise SystemExit(f"Live provider smoke blocked: {error.code}") from None
    finally:
        print(json.dumps([
            {key: event.get(key) for key in ("requested_model", "outcome", "latency_ms")}
            for event in ai.events
        ]), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
