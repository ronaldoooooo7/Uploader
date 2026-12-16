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


def audit_data(job, domain=None, subdomain=None):
    target_domain = domain if domain is not None else job["domain"]
    raw_subdomain = subdomain["subdomain"] if subdomain is not None else job["subdomain"]
    login_url = subdomain["loginUrl"] if subdomain is not None else job.get("loginUrl")
    return {
        "id": str(job["id"]), "jobId": str(job["jobId"]) if job.get("jobId") else None,
        "target": target_domain, "subdomain": _hostname(raw_subdomain, target_domain),
        "loginPage": login_url or "", "sensitivity": "", "stage": job["status"],
        "priority": job["priority"], "selectedStatuses": list(job.get("selectedStatuses") or []),
        "total": job["totalCount"], "checked": job["processedCount"],
        "valid": job["validCount"], "createdAt": job.get("createdAt"),
        "startedAt": job.get("startedAt"), "endedAt": job.get("endedAt"), "screenshots": [],
    }


def audit_job_data(job):
    payload = {
        "jobId": str(job["jobId"]),
        "totalCount": job["totalCount"],
        "processedCount": job["processedCount"],
        "validCount": job["validCount"],
        "status": job["status"],
        "domainCount": job.get("domainCount", len(job.get("domains") or [])),
        "subdomainCount": job.get("subdomainCount", 0),
        "domains": list(job.get("domains") or []),
        "priority": job.get("priority", 0),
        "createdAt": job.get("createdAt") or job.get("CreatedAt"),
        "startedAt": job.get("startedAt") or job.get("StartedAt"),
        "endedAt": job.get("endedAt") or job.get("EndAt"),
    }
    if "stageCounts" in job:
        payload["stageCounts"] = dict(job["stageCounts"])
    return payload


def get_profile(domain):
    row = get_domain(domain)
    audits = []
    page_num = 1
    while True:
        page = engine_client.request(
            "GET",
            "bruteforce-page/",
            params={
                "target": row["domain"],
                "page_size": 500,
                "ordering": "-created_at,-id",
                "page": page_num,
            },
        )
        audits.extend(audit_data(job) for job in page["results"])
        if not page.get("next") or not page["results"]:
            break
        page_num += 1
    return target_data(row), audits


def _technology(item):
    name, version, category = item
    return {"name": name, "version": version, "category": category}


def _technology_order(item):
    name, version, category = item
    return name, version or "", category
