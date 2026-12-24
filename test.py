import uuid
from backend import resume_travel_agent, run_travel_agent

user_input = input("Enter travel request: ").strip()
if not user_input:
    raise SystemExit("Please enter a non-empty travel request.")

thread_id = f"cli_{uuid.uuid4().hex[:10]}"

response = run_travel_agent(
    user_input=user_input,
    thread_id=thread_id,
)

if not response.get("guardrail_allowed", True):
    print("\nGUARDRAIL BLOCKED REQUEST:\n")
    print(response.get("guardrail_reason") or response["answer"])
else:
    print("\nSELECTED AGENTS:", response.get("selected_agents", []))
    if response.get("supervisor_reasoning"):
        print("SUPERVISOR REASONING:", response["supervisor_reasoning"])

    if response.get("requires_approval"):
        print("\nDRAFT ITINERARY (AWAITING APPROVAL):\n")
        print(response.get("itinerary") or response["answer"])
        print("\n" + (response.get("approval_request") or "Approve this draft?"))

        decision = input("\nApprove draft? (y/n): ").strip().lower()
        approved = decision in {"y", "yes"}
        feedback = ""
        if not approved:
            feedback = input("Enter revision feedback: ").strip()

        response = resume_travel_agent(
            thread_id=response["thread_id"],
            approved=approved,
            feedback=feedback,
        )

    print("\nFINAL RESPONSE:\n")
    print(response["answer"])
