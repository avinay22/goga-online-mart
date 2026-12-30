"""One error type for every problem that comes back from the backend.

The blueprint promises "one standard error format" (section 11). Until B11 shows
the real shape we assume:  {"error": {"code": "...", "message": "..."}}
"""


class ApiError(Exception):
    def __init__(self, code, message, status=400, details=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details or {}
