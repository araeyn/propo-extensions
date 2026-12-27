# Meeting

## {{title}}

Date: {{date:dddd D MMMM YYYY}}
Time: {{time}}

### Who

- {{cursor}}

### Notes

<% tp.file.cursor(2) %>

### Next steps

- [ ] 

# Daily Note

## <% tp.date.now("dddd D MMMM YYYY") %>

Yesterday: [[<% tp.date.yesterday("YYYY-MM-DD") %>]]
Tomorrow: [[<% tp.date.tomorrow("YYYY-MM-DD") %>]]

## Plan

- [ ] <% tp.file.cursor(1) %>

# Week Ahead

<%* for (let day = 1; day <= 5; day++) { -%>
- [ ] <% tp.date.weekday("dddd D MMM", day, tp.date.now("YYYY-MM-DD", 6), "YYYY-MM-DD") %>
<%* } %>

# Quote

> {{selection}}{{cursor}}
>
> — 
