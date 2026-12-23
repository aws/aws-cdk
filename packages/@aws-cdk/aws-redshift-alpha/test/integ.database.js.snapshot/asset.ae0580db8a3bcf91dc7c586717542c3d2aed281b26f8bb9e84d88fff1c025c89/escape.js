"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.quoteIdentifier = quoteIdentifier;
exports.quoteQualifiedIdentifier = quoteQualifiedIdentifier;
exports.quoteLiteral = quoteLiteral;
/** A valid bare identifier (letter/underscore then letters, digits, `_`, or `$`); needs no quoting. */
const BARE_IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_$]*$/u;
/** Returns a bare-safe identifier unchanged; otherwise double-quotes it, doubling embedded double quotes. */
function quoteIdentifier(identifier) {
    if (BARE_IDENTIFIER.test(identifier)) {
        return identifier;
    }
    return `"${identifier.replace(/"/g, '""')}"`;
}
/** Applies {@link quoteIdentifier} to each `.`-separated component, keeping the dot separator. */
function quoteQualifiedIdentifier(qualified) {
    return qualified.split('.').map(quoteIdentifier).join('.');
}
/**
 * Quotes a SQL string literal, doubling any embedded backslash and then any embedded single quote.
 *
 * Redshift processes backslash escape sequences in string literals, so a backslash is doubled to be read as written.
 */
function quoteLiteral(literal) {
    return `'${literal.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
}
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoiZXNjYXBlLmpzIiwic291cmNlcyI6WyJlc2NhcGUudHMiXSwibmFtZXMiOltdLCJtYXBwaW5ncyI6Ijs7Ozs7QUFBQSx1R0FBdUc7QUFDdkcsTUFBTSxlQUFlLEdBQUcsNEJBQTRCLENBQUM7QUFFckQsNkdBQTZHO0FBQzdHLHlCQUFnQyxVQUFrQjtJQUNoRCxJQUFJLGVBQWUsQ0FBQyxJQUFJLENBQUMsVUFBVSxDQUFDLEVBQUUsQ0FBQztRQUNyQyxPQUFPLFVBQVUsQ0FBQztJQUNwQixDQUFDO0lBQ0QsT0FBTyxJQUFJLFVBQVUsQ0FBQyxPQUFPLENBQUMsSUFBSSxFQUFFLElBQUksQ0FBQyxHQUFHLENBQUM7QUFDL0MsQ0FBQztBQUVELGtHQUFrRztBQUNsRyxrQ0FBeUMsU0FBaUI7SUFDeEQsT0FBTyxTQUFTLENBQUMsS0FBSyxDQUFDLEdBQUcsQ0FBQyxDQUFDLEdBQUcsQ0FBQyxlQUFlLENBQUMsQ0FBQyxJQUFJLENBQUMsR0FBRyxDQUFDLENBQUM7QUFDN0QsQ0FBQztBQUVEOzs7O0dBSUc7QUFDSCxzQkFBNkIsT0FBZTtJQUMxQyxPQUFPLElBQUksT0FBTyxDQUFDLE9BQU8sQ0FBQyxLQUFLLEVBQUUsTUFBTSxDQUFDLENBQUMsT0FBTyxDQUFDLElBQUksRUFBRSxJQUFJLENBQUMsR0FBRyxDQUFDO0FBQ25FLENBQUMiLCJzb3VyY2VzQ29udGVudCI6WyIvKiogQSB2YWxpZCBiYXJlIGlkZW50aWZpZXIgKGxldHRlci91bmRlcnNjb3JlIHRoZW4gbGV0dGVycywgZGlnaXRzLCBgX2AsIG9yIGAkYCk7IG5lZWRzIG5vIHF1b3RpbmcuICovXG5jb25zdCBCQVJFX0lERU5USUZJRVIgPSAvXltcXHB7TH1fXVtcXHB7TH1cXHB7Tn1fJF0qJC91O1xuXG4vKiogUmV0dXJucyBhIGJhcmUtc2FmZSBpZGVudGlmaWVyIHVuY2hhbmdlZDsgb3RoZXJ3aXNlIGRvdWJsZS1xdW90ZXMgaXQsIGRvdWJsaW5nIGVtYmVkZGVkIGRvdWJsZSBxdW90ZXMuICovXG5leHBvcnQgZnVuY3Rpb24gcXVvdGVJZGVudGlmaWVyKGlkZW50aWZpZXI6IHN0cmluZyk6IHN0cmluZyB7XG4gIGlmIChCQVJFX0lERU5USUZJRVIudGVzdChpZGVudGlmaWVyKSkge1xuICAgIHJldHVybiBpZGVudGlmaWVyO1xuICB9XG4gIHJldHVybiBgXCIke2lkZW50aWZpZXIucmVwbGFjZSgvXCIvZywgJ1wiXCInKX1cImA7XG59XG5cbi8qKiBBcHBsaWVzIHtAbGluayBxdW90ZUlkZW50aWZpZXJ9IHRvIGVhY2ggYC5gLXNlcGFyYXRlZCBjb21wb25lbnQsIGtlZXBpbmcgdGhlIGRvdCBzZXBhcmF0b3IuICovXG5leHBvcnQgZnVuY3Rpb24gcXVvdGVRdWFsaWZpZWRJZGVudGlmaWVyKHF1YWxpZmllZDogc3RyaW5nKTogc3RyaW5nIHtcbiAgcmV0dXJuIHF1YWxpZmllZC5zcGxpdCgnLicpLm1hcChxdW90ZUlkZW50aWZpZXIpLmpvaW4oJy4nKTtcbn1cblxuLyoqXG4gKiBRdW90ZXMgYSBTUUwgc3RyaW5nIGxpdGVyYWwsIGRvdWJsaW5nIGFueSBlbWJlZGRlZCBiYWNrc2xhc2ggYW5kIHRoZW4gYW55IGVtYmVkZGVkIHNpbmdsZSBxdW90ZS5cbiAqXG4gKiBSZWRzaGlmdCBwcm9jZXNzZXMgYmFja3NsYXNoIGVzY2FwZSBzZXF1ZW5jZXMgaW4gc3RyaW5nIGxpdGVyYWxzLCBzbyBhIGJhY2tzbGFzaCBpcyBkb3VibGVkIHRvIGJlIHJlYWQgYXMgd3JpdHRlbi5cbiAqL1xuZXhwb3J0IGZ1bmN0aW9uIHF1b3RlTGl0ZXJhbChsaXRlcmFsOiBzdHJpbmcpOiBzdHJpbmcge1xuICByZXR1cm4gYCcke2xpdGVyYWwucmVwbGFjZSgvXFxcXC9nLCAnXFxcXFxcXFwnKS5yZXBsYWNlKC8nL2csIFwiJydcIil9J2A7XG59XG4iXX0=