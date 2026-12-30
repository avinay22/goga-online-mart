"""Input checks. Every function returns (clean_value, error_message_or_None)."""
import re

MOBILE_RE = re.compile(r"^[6-9]\d{9}$")


def clean_mobile(raw):
    digits = re.sub(r"[\s\-]", "", raw or "")
    if digits.startswith("+91"):
        digits = digits[3:]
    elif digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    elif digits.startswith("0") and len(digits) == 11:
        digits = digits[1:]
    if not digits:
        return "", "Please enter your mobile number."
    if not MOBILE_RE.match(digits):
        return digits, "Enter a valid 10-digit Indian mobile number (starts with 6, 7, 8 or 9)."
    return digits, None


def clean_otp(raw):
    otp = (raw or "").strip()
    if not re.fullmatch(r"\d{6}", otp):
        return otp, "Enter the 6-digit OTP."
    return otp, None


def clean_name(raw, required=False):
    name = " ".join((raw or "").split())
    if required and not name:
        return name, "Please enter a name."
    if len(name) > 60:
        return name, "Name is too long (maximum 60 characters)."
    return name, None


def clean_address(form):
    """Returns (data, errors{field: message})."""
    errors = {}
    data = {
        "label": " ".join((form.get("label") or "Home").split())[:30] or "Home",
        "name": " ".join((form.get("name") or "").split()),
        "phone": "",
        "line1": " ".join((form.get("line1") or "").split()),
        "landmark": " ".join((form.get("landmark") or "").split()),
        "locality": " ".join((form.get("locality") or "").split()),
        "pincode": (form.get("pincode") or "").strip(),
        "is_default": form.get("is_default") == "on",
    }
    if not data["name"]:
        errors["name"] = "Enter the receiver's name."
    data["phone"], phone_err = clean_mobile(form.get("phone"))
    if phone_err:
        errors["phone"] = phone_err
    if len(data["line1"]) < 5:
        errors["line1"] = "Enter house / street details (at least 5 characters)."
    if not data["locality"]:
        errors["locality"] = "Enter your village or town."
    if not re.fullmatch(r"\d{6}", data["pincode"]):
        errors["pincode"] = "Enter a 6-digit PIN code."
    try:
        data["lat"] = float(form.get("lat"))
        data["lng"] = float(form.get("lng"))
        if not (-90 <= data["lat"] <= 90 and -180 <= data["lng"] <= 180):
            raise ValueError
    except (TypeError, ValueError):
        errors["location"] = "Please pin your location on the map."
    return data, errors


def clean_rating(raw):
    try:
        rating = int(raw)
    except (TypeError, ValueError):
        return None, "Please choose a star rating."
    if not 1 <= rating <= 5:
        return None, "Rating must be between 1 and 5."
    return rating, None


def clean_text(raw, minimum=0, maximum=500, label="Text"):
    text = (raw or "").strip()
    if len(text) < minimum:
        return text, "%s must be at least %d characters." % (label, minimum)
    if len(text) > maximum:
        return text, "%s is too long (maximum %d characters)." % (label, maximum)
    return text, None
