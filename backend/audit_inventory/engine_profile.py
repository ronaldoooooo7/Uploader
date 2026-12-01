from collections import Counter
from urllib.parse import quote

from rest_framework.exceptions import NotFound

from offline_technology import engine_client


def _hostname(value, domain):
    if value == "@":
        return domain
    if value == domain or value.endswith("." + domain):
        return value
    return f"{value}.{domain}"


def domain_resource(domain):
    if domain in (".", "..") or any(char in domain for char in "/\\"):
        raise NotFound()
    return f"domains/{quote(domain, safe='')}/"


def get_domain(domain):
    return engine_client.request("GET", domain_resource(domain))


def target_data(row):
    domain = row["domain"]
    subdomains = []
    technology_counts = Counter()
    for subdomain in row["subdomains"]:
        hostname = _hostname(subdomain["subdomain"], domain)
        login_url = subdomain["loginUrl"] or None
        technologies = {
            (detection["technology"]["name"], detection["version"], category["name"])
            for detection in subdomain["technologies"]
            for category in detection["technology"]["categories"] or [{"name": "Uncategorized"}]
        }
        technology_counts.update(technologies)
        subdomains.append({
            "subdomain": hostname,
            "loginPage": login_url,
            "sensitivity": None,
            "technologies": [_technology(item) for item in sorted(technologies, key=_technology_order)],
        })
    return {
        "domain": domain, "suffix": "", "enriched": row["enrichStatus"] == "done",
        "business": row["business"], "company": row["company"], "nationality": row["nationality"],
        "language": row["language"], "discoveredAt": None, "subdomains": subdomains,
        "technologies": [
            {**_technology(item), "count": technology_counts[item]}
            for item in sorted(technology_counts, key=_technology_order)
        ],
        "loginPages": [sub["loginPage"] for sub in subdomains if sub["loginPage"]],
    }


def audit_data(job, domain, subdomain):
    return {
        "id": str(job["id"]), "target": domain, "subdomain": _hostname(subdomain["subdomain"], domain),
        "loginPage": subdomain["loginUrl"] or "", "sensitivity": "", "stage": job["status"],
        "priority": job["priority"], "total": job["totalCount"], "checked": job["processedCount"],
        "valid": job["validCount"], "createdAt": job.get("createdAt"),
        "startedAt": job.get("startedAt"), "endedAt": job.get("endedAt"), "screenshots": [],
    }


def get_profile(domain):
    row = get_domain(domain)
    audits = [
        audit_data(job, row["domain"], subdomain)
        for subdomain in row["subdomains"]
        for job in engine_client.collection("bruteforces/", subdomainId=subdomain["id"])
    ]
    audits.sort(key=lambda audit: (audit["createdAt"] or "", int(audit["id"])), reverse=True)
    return target_data(row), audits


def _technology(item):
    name, version, category = item
    return {"name": name, "version": version, "category": category}


def _technology_order(item):
    name, version, category = item
    return name, version or "", category
